<?php
define('ABSPATH', __DIR__);
require __DIR__ . '/../candidate/elmagdeg-shipping/includes/class-elm-shipping.php';
$cases = array(
    array('new','picked_up',true), array('new','failed',true), array('new','delivered',false),
    array('picked_up','with_courier',true), array('picked_up','delivered',false),
    array('with_courier','out_for_delivery',true), array('with_courier','new',false),
    array('out_for_delivery','delivered',true), array('out_for_delivery','picked_up',false),
    array('failed','with_courier',true), array('failed','out_for_delivery',true), array('failed','returned',true),
    array('failed','delivered',false), array('delivered','returned',true),
    array('delivered','out_for_delivery',false), array('returned','new',false),
    array('returned','returned',false), array('unknown','new',false)
);
$failed = 0;
foreach ($cases as $i => $case) {
    $actual = ELM_Shipping::can_transition($case[0], $case[1]);
    if ($actual !== $case[2]) { echo 'FAIL case ' . ($i + 1) . PHP_EOL; $failed++; }
}
echo (count($cases) - $failed) . '/' . count($cases) . " transition tests passed" . PHP_EOL;
exit($failed ? 1 : 0);
