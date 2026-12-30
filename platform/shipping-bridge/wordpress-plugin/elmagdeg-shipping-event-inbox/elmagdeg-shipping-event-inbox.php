<?php
/**
 * Plugin Name: Elmagdeg Shipping Event Inbox
 * Description: Receives signed shipping lifecycle callbacks and stores them idempotently. It does not modify store orders.
 * Version: 0.1.0
 * Requires PHP: 8.1
 */

if (!defined('ABSPATH')) {
    exit;
}

final class Elmagdeg_Shipping_Event_Inbox {
    private const REST_NAMESPACE = 'elmagdeg-shipping/v1';
    private const REST_ROUTE = '/events';
    private const MAX_BODY_BYTES = 65536;
    private const CLOCK_SKEW_SECONDS = 300;
    private const ALLOWED_EVENTS = [
        'shipping.store_order.shipment_created',
        'shipping.store_order.status.created',
        'shipping.store_order.status.assigned',
        'shipping.store_order.status.picked_up',
        'shipping.store_order.status.in_transit',
        'shipping.store_order.status.delivered',
        'shipping.store_order.status.failed',
        'shipping.store_order.status.returned',
        'shipping.store_order.status.cancelled',
        'shipping.shipment.created',
        'shipping.shipment.assigned',
        'shipping.shipment.picked_up',
        'shipping.shipment.in_transit',
        'shipping.shipment.delivered',
        'shipping.shipment.failed',
        'shipping.shipment.returned',
        'shipping.shipment.cancelled',
    ];
    public static function boot(): void {
        add_action('rest_api_init', [self::class, 'register_route']);
    }

    public static function activate(): void {
        global $wpdb;
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        $table = self::table_name();
        $charset = $wpdb->get_charset_collate();
        $sql = "CREATE TABLE {$table} (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            event_id char(36) NOT NULL,
            key_id varchar(64) NOT NULL,
            event_type varchar(120) NOT NULL,
            issued_at datetime NOT NULL,
            payload_hash char(64) NOT NULL,
            raw_payload longtext NOT NULL,
            received_at datetime NOT NULL,
            PRIMARY KEY  (id),
            UNIQUE KEY event_id (event_id),
            KEY event_type_received (event_type, received_at)
        ) {$charset};";
        dbDelta($sql);
    }

    private static function table_name(): string {
        global $wpdb;
        return $wpdb->prefix . 'elmagdeg_shipping_inbox';
    }

    public static function register_route(): void {
        register_rest_route(self::REST_NAMESPACE, self::REST_ROUTE, [
            'methods' => 'POST',
            'callback' => [self::class, 'receive'],
            'permission_callback' => '__return_true',
        ]);
    }

    private static function error(string $code, int $status): WP_Error {
        return new WP_Error($code, 'Shipping event rejected.', ['status' => $status]);
    }

    private static function keyring(): array {
        if (!defined('ELMAGDEG_SHIPPING_WEBHOOK_KEYS') || !is_array(ELMAGDEG_SHIPPING_WEBHOOK_KEYS)) {
            return [];
        }
        return ELMAGDEG_SHIPPING_WEBHOOK_KEYS;
    }

    public static function receive(WP_REST_Request $request) {
        global $wpdb;

        $raw = $request->get_body();
        if (!is_string($raw) || $raw === '' || strlen($raw) > self::MAX_BODY_BYTES) {
            return self::error('shipping_body_invalid', 413);
        }

        $key_id = (string) $request->get_header('x-elmagd-key-id');
        $timestamp = (string) $request->get_header('x-elmagd-timestamp');
        $signature_header = (string) $request->get_header('x-elmagd-signature');
        if (!preg_match('/^[A-Za-z0-9._-]{1,64}$/', $key_id)
            || !preg_match('/^\d{10}$/', $timestamp)
            || !preg_match('/^sha256=[a-f0-9]{64}$/i', $signature_header)) {
            return self::error('shipping_signature_required', 401);
        }

        $keys = self::keyring();
        $secret = $keys[$key_id] ?? null;
        if (!is_string($secret) || strlen($secret) < 32) {
            return self::error('shipping_signature_invalid', 401);
        }

        $sent_at = (int) $timestamp;
        if (abs(time() - $sent_at) > self::CLOCK_SKEW_SECONDS) {
            return self::error('shipping_signature_expired', 401);
        }

        $expected = hash_hmac('sha256', $timestamp . '.' . $raw, $secret);
        $supplied = substr($signature_header, 7);
        if (!hash_equals($expected, strtolower($supplied))) {
            return self::error('shipping_signature_invalid', 401);
        }

        $event = json_decode($raw, true);
        if (!is_array($event) || array_is_list($event)
            || ($event['schema_version'] ?? null) !== 1
            || ($event['issuer'] ?? '') !== 'elmagdeg-shipping'
            || !is_string($event['event_id'] ?? null)
            || !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i', $event['event_id'])
            || !is_string($event['event_type'] ?? null)
            || !in_array($event['event_type'], self::ALLOWED_EVENTS, true)
            || !is_string($event['issued_at'] ?? null)
            || !is_array($event['data'] ?? null)
            || array_is_list($event['data'])) {
            return self::error('shipping_event_invalid', 400);
        }

        $issued = strtotime($event['issued_at']);
        if ($issued === false || abs(time() - $issued) > self::CLOCK_SKEW_SECONDS) {
            return self::error('shipping_event_time_invalid', 400);
        }

        $data = $event['data'];
        if (empty($data['storeOrderId']) || !is_scalar($data['storeOrderId'])
            || strlen((string) $data['storeOrderId']) > 128) {
            return self::error('shipping_order_reference_missing', 400);
        }

        // issued_at is refreshed on every retry by the sender; deduplicate the immutable event content.
        $semantic = json_encode([
            'issuer' => $event['issuer'],
            'event_type' => $event['event_type'],
            'schema_version' => $event['schema_version'],
            'data' => $event['data'],
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if (!is_string($semantic)) {
            return self::error('shipping_event_invalid', 400);
        }
        $hash = hash('sha256', $semantic);
        $table = self::table_name();
        $existing = $wpdb->get_row($wpdb->prepare(
            "SELECT payload_hash FROM {$table} WHERE event_id = %s LIMIT 1",
            $event['event_id']
        ), ARRAY_A);

        if (is_array($existing)) {
            if (!hash_equals((string) $existing['payload_hash'], $hash)) {
                return self::error('shipping_event_id_conflict', 409);
            }
            return new WP_REST_Response(['ok' => true, 'duplicate' => true], 200);
        }

        $inserted = $wpdb->insert($table, [
            'event_id' => $event['event_id'],
            'key_id' => $key_id,
            'event_type' => $event['event_type'],
            'issued_at' => gmdate('Y-m-d H:i:s', $issued),
            'payload_hash' => $hash,
            'raw_payload' => $raw,
            'received_at' => current_time('mysql', true),
        ], ['%s', '%s', '%s', '%s', '%s', '%s', '%s']);

        if ($inserted === false) {
            // A concurrent duplicate may have won the unique-key race.
            $existing = $wpdb->get_row($wpdb->prepare(
                "SELECT payload_hash FROM {$table} WHERE event_id = %s LIMIT 1",
                $event['event_id']
            ), ARRAY_A);
            if (is_array($existing) && hash_equals((string) $existing['payload_hash'], $hash)) {
                return new WP_REST_Response(['ok' => true, 'duplicate' => true], 200);
            }
            return self::error('shipping_event_persist_failed', 503);
        }

        // Intentionally inbox-only: no WooCommerce/HivePress order mutation is performed.
        return new WP_REST_Response(['ok' => true, 'received' => true], 202);
    }
}

register_activation_hook(__FILE__, [Elmagdeg_Shipping_Event_Inbox::class, 'activate']);
Elmagdeg_Shipping_Event_Inbox::boot();
