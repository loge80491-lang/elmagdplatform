<?php
declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
define('ARRAY_A', 'ARRAY_A');
function add_action($hook, $callback): void {}
function register_activation_hook($file, $callback): void {}
function register_rest_route($namespace, $route, $args): void {}

class WP_Error {
    public function __construct(public string $code, public string $message, public array $data = []) {}
}
class WP_REST_Request {
    public function __construct(private string $body, private array $headers = []) {}
    public function get_body(): string { return $this->body; }
    public function get_header(string $name): string { return (string)($this->headers[strtolower($name)] ?? ''); }
}
class WP_REST_Response {
    public function __construct(public array $data, public int $status) {}
}
function current_time(string $type, bool $gmt = false): string { return gmdate('Y-m-d H:i:s'); }

class FakeWpdb {
    public string $prefix = 'wp_';
    public array $rows = [];
    public function prepare(string $query, ...$args): array { return [$query, $args]; }
    public function get_row($prepared, $output = null): ?array {
        [$query, $args] = $prepared;
        $eventId = (string)($args[0] ?? '');
        return $this->rows[$eventId] ?? null;
    }
    public function insert(string $table, array $data, array $formats = []): int|false {
        if (isset($this->rows[$data['event_id']])) return false;
        $this->rows[$data['event_id']] = ['payload_hash' => $data['payload_hash']] + $data;
        return 1;
    }
}
$GLOBALS['wpdb'] = new FakeWpdb();
define('ELMAGDEG_SHIPPING_WEBHOOK_KEYS', [
    'ci-key' => 'ci-only-secret-that-is-long-enough-for-hmac-tests-123'
]);

require_once __DIR__ . '/elmagdeg-shipping-event-inbox.php';

function assert_true(bool $condition, string $message): void {
    if (!$condition) throw new RuntimeException($message);
}
function send_event(array $event, int $timestampOffset = 0, ?string $secretOverride = null) {
    $raw = json_encode($event, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $timestamp = (string)(time() + $timestampOffset);
    $secret = $secretOverride ?? ELMAGDEG_SHIPPING_WEBHOOK_KEYS['ci-key'];
    $signature = hash_hmac('sha256', $timestamp . '.' . $raw, $secret);
    return Elmagdeg_Shipping_Event_Inbox::receive(new WP_REST_Request($raw, [
        'x-elmagd-key-id' => 'ci-key',
        'x-elmagd-timestamp' => $timestamp,
        'x-elmagd-signature' => 'sha256=' . $signature,
    ]));
}

$base = [
    'event_id' => 'f5a4c6d8-1234-4234-9234-123456789abc',
    'issuer' => 'elmagdeg-shipping',
    'event_type' => 'shipping.store_order.shipment_created',
    'issued_at' => gmdate('c'),
    'schema_version' => 1,
    'data' => [
        'storeOrderId' => 'STORE-CI-100',
        'trackingCode' => 'MGCI100',
        'currentShipmentState' => 'created',
    ],
];

try {
    $badSignatureRaw = json_encode($base, JSON_UNESCAPED_SLASHES);
    $badTimestamp = (string)time();
    $bad = Elmagdeg_Shipping_Event_Inbox::receive(new WP_REST_Request($badSignatureRaw, [
        'x-elmagd-key-id' => 'ci-key',
        'x-elmagd-timestamp' => $badTimestamp,
        'x-elmagd-signature' => 'sha256=' . str_repeat('0', 64),
    ]));
    assert_true($bad instanceof WP_Error && $bad->data['status'] === 401, 'invalid signature must be rejected');

    $stale = send_event($base, -301);
    assert_true($stale instanceof WP_Error && $stale->data['status'] === 401, 'stale timestamp must be rejected');

    $unsupportedEvent = $base;
    $unsupportedEvent['event_type'] = 'shipping.partner.approved';
    $unsupported = send_event($unsupportedEvent);
    assert_true($unsupported instanceof WP_Error && $unsupported->data['status'] === 400, 'unsupported event must be rejected');

    $created = send_event($base);
    assert_true($created instanceof WP_REST_Response && $created->status === 202, 'valid event must be accepted');

    $retry = $base;
    $retry['issued_at'] = gmdate('c', time() + 1);
    $duplicate = send_event($retry);
    assert_true($duplicate instanceof WP_REST_Response && $duplicate->status === 200 && $duplicate->data['duplicate'] === true, 'same event with refreshed issued_at must deduplicate');

    $conflict = $base;
    $conflict['data']['trackingCode'] = 'CHANGED';
    $changed = send_event($conflict);
    assert_true($changed instanceof WP_Error && $changed->data['status'] === 409, 'same event ID with changed data must conflict');

    $storeStatus = $base;
    $storeStatus['event_id'] = 'f5a4c6d8-1234-4234-9234-123456789abd';
    $storeStatus['event_type'] = 'shipping.store_order.status.delivered';
    $storeStatus['data']['currentShipmentState'] = 'delivered';
    $statusResult = send_event($storeStatus);
    assert_true($statusResult instanceof WP_REST_Response && $statusResult->status === 202, 'store order status event must be accepted');

    $shipmentStatus = $base;
    $shipmentStatus['event_id'] = 'f5a4c6d8-1234-4234-9234-123456789abe';
    $shipmentStatus['event_type'] = 'shipping.shipment.in_transit';
    $shipmentStatus['data']['currentShipmentState'] = 'in_transit';
    $shipmentResult = send_event($shipmentStatus);
    assert_true($shipmentResult instanceof WP_REST_Response && $shipmentResult->status === 202, 'linked shipment status event must be accepted');

    echo "WordPress shipping inbox tests passed: signature, freshness, event allowlist, inbox insert, retry idempotency, payload conflict, and lifecycle statuses.\\n";
} catch (Throwable $error) {
    fwrite(STDERR, $error->getMessage() . "\\n");
    exit(1);
}
