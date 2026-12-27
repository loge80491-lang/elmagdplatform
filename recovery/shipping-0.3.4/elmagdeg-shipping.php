<?php
/**
 * Plugin Name: Elmagdeg Shipping
 * Description: Arabic shipment registration, status history and public tracking for Elmagdeg.
 * Version: 0.3.4
 * Requires at least: 6.0
 * Requires PHP: 7.4
 * Author: Elmagdeg
 * Text Domain: elmagdeg-shipping
 */
if (!defined('ABSPATH')) { exit; }
define('ELM_SHIP_VERSION', '0.3.4');
define('ELM_SHIP_DIR', plugin_dir_path(__FILE__));
require_once ELM_SHIP_DIR . 'includes/class-elm-shipping.php';
register_activation_hook(__FILE__, array('ELM_Shipping', 'activate'));
add_action('plugins_loaded', array('ELM_Shipping', 'init'));
