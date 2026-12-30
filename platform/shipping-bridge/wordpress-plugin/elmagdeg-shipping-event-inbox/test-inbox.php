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
    public bool $failInsert = false;
    public ?array $raceInsert = null;
    public function prepare(string $query, ...$args): array { return [$query, $args]; }
    public function get_row($prepared, $output = null): ?array {
        [$query, $args] = $prepared;
        $eventId = (string)($args[0] ?? '');
        return $this->rows[$eventId] ?? null;
    }
    public function insert(string $table, array $data, array $formats = []): int|false {
        if ($this->failInsert) return false;
        if ($this->raceInsert !== null) {
            $race = $this->raceInsert;
            $this->raceInsert = null;
            $this->rows[$race['event_id']] = ['payload_hash' => $race['payload_hash']];
            return false;
        }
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
    $exactRaw = json_encode($base, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $exactTimestamp = (string)time();
    $exactSignature = hash_hmac('sha256', $exactTimestamp . '.' . $exactRaw, ELMAGDEG_SHIPPING_WEBHOOK_KEYS['ci-key']);
    $tamperedBody = Elmagdeg_Shipping_Event_Inbox::receive(new WP_REST_Request($exactRaw . " ", [
        'x-elmagd-key-id' => 'ci-key',
        'x-elmagd-timestamp' => $exactTimestamp,
        'x-elmagd-signature' => 'sha256=' . $exactSignature,
    ]));
    assert_true($tamperedBody instanceof WP_Error && $tamperedBody->data['status'] === 401, 'signature must cover exact raw request bytes');

    $numericOrder = $base;
    $numericOrder['event_id'] = 'f5a4c6d8-1234-4234-9234-123456789ac1';
    $numericOrder['data']['storeOrderId'] = 12345;
    $numericOrderResult = send_event($numericOrder);
    assert_true($numericOrderResult instanceof WP_Error && $numericOrderResult->data['status'] === 400, 'store order ID must be a string');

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

    $oversized = Elmagdeg_Shipping_Event_Inbox::receive(new WP_REST_Request(str_repeat('x', 65537)));
    assert_true($oversized instanceof WP_Error && $oversized->data['status'] === 413, 'oversized body must be rejected');

    $unknownKeyRaw = json_encode($base, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $unknownKeyTimestamp = (string)time();
    $unknownKeySignature = hash_hmac('sha256', $unknownKeyTimestamp . '.' . $unknownKeyRaw, 'ci-only-secret-that-is-long-enough-for-hmac-tests-123');
    $unknownKey = Elmagdeg_Shipping_Event_Inbox::receive(new WP_REST_Request($unknownKeyRaw, [
        'x-elmagd-key-id' => 'unknown-key',
        'x-elmagd-timestamp' => $unknownKeyTimestamp,
        'x-elmagd-signature' => 'sha256=' . $unknownKeySignature,
    ]));
    assert_true($unknownKey instanceof WP_Error && $unknownKey->data['status'] === 401, 'unknown key ID must be rejected');

    $staleEnvelope = $base;
    $staleEnvelope['issued_at'] = gmdate('c', time() - 301);
    $staleIssuedAt = send_event($staleEnvelope);
    assert_true($staleIssuedAt instanceof WP_Error && $staleIssuedAt->data['status'] === 400, 'stale envelope issued_at must be rejected');

    $missingOrder = $base;
    $missingOrder['event_id'] = 'f5a4c6d8-1234-4234-9234-123456789abf';
    unset($missingOrder['data']['storeOrderId']);
    $missingOrderResult = send_event($missingOrder);
    assert_true($missingOrderResult instanceof WP_Error && $missingOrderResult->data['status'] === 400, 'missing store order ID must be rejected');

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

    $dbFailure = $base;
    $dbFailure['event_id'] = 'f5a4c6d8-1234-4234-9234-123456789ac0';
    $GLOBALS['wpdb']->failInsert = true;
    $dbFailureResult = send_event($dbFailure);
    $GLOBALS['wpdb']->failInsert = false;
    assert_true($dbFailureResult instanceof WP_Error && $dbFailureResult->data['status'] === 503, 'database write failure must return retryable 503');

    $raceEvent = $base;
    $raceEvent['event_id'] = 'f5a4c6d8-1234-4234-9234-123456789ac2';
    $raceStored = $raceEvent;
    $raceStored['data']['trackingCode'] = 'RACE-OTHER';
    $raceSemantic = json_encode([
        'issuer' => $raceStored['issuer'],
        'event_type' => $raceStored['event_type'],
        'schema_version' => $raceStored['schema_version'],
        'data' => $raceStored['data'],
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $GLOBALS['wpdb']->raceInsert = [
        'event_id' => $raceEvent['event_id'],
        'payload_hash' => hash('sha256', $raceSemantic),
    ];
    $raceConflictResult = send_event($raceEvent);
    assert_true($raceConflictResult instanceof WP_Error && $raceConflictResult->data['status'] === 409, 'concurrent same-ID changed payload must return conflict, not retryable database error');

    $storeStatus = $base;
    $storeStatus['event_id'] = 'f5a4c6d8-1234-4234-9234-123456789abd';
    $storeStatus['event_type'] = 'shipping.shipment.delivered';
    $storeStatus['data']['currentShipmentState'] = 'delivered';
    $statusResult = send_event($storeStatus);
    assert_true($statusResult instanceof WP_REST_Response && $statusResult->status === 202, 'linked shipment delivered event must be accepted');

    $shipmentStatus = $base;
    $shipmentStatus['event_id'] = 'f5a4c6d8-1234-4234-9234-123456789abe';
    $shipmentStatus['event_type'] = 'shipping.shipment.in_transit';
    $shipmentStatus['data']['currentShipmentState'] = 'in_transit';
    $shipmentResult = send_event($shipmentStatus);
    assert_true($shipmentResult instanceof WP_REST_Response && $shipmentResult->status === 202, 'linked shipment status event must be accepted');

    echo "WordPress shipping inbox tests passed: exact raw-body signature, key ID, freshness, size limit, event allowlist, strict order reference, inbox insert, retry idempotency, payload conflict, database failure, concurrent idempotency conflict, and lifecycle statuses.\\n";
} catch (Throwable $error) {
    fwrite(STDERR, $error->getMessage() . "\\n");
    exit(1);
}
