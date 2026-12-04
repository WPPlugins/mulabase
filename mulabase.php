<?php
/**
 * Plugin Name:       Mulabase
 * Plugin URI:        https://mulabase.com/developers/#wordpress
 * Description:       Take-home pay (PAYE), mobile money fees, fee tables, loan and savings calculators and central bank rates for 12 African countries. Figures update themselves when tax bands or tariffs change.
 * Version:           1.0.0
 * Requires at least: 6.3
 * Requires PHP:      7.4
 * Author:            Mulabase
 * Author URI:        https://mulabase.com
 * License:           GPLv2 or later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       mulabase
 *
 * @package Mulabase
 */

// Calculators and live money figures for African sites. The site downloads
// the rules from the Mulabase Open Data API twice a day and keeps a copy;
// widgets calculate in the visitor's browser, so visitors never contact Mulabase.

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'MULABASE_VERSION', '1.0.0' );
define( 'MULABASE_FILE', __FILE__ );
define( 'MULABASE_URL', plugin_dir_url( __FILE__ ) );
define( 'MULABASE_API', 'https://mulabase.com/api/open/v1' );

require_once __DIR__ . '/includes/data.php';
require_once __DIR__ . '/includes/render.php';
require_once __DIR__ . '/includes/blocks.php';
if ( is_admin() ) {
	require_once __DIR__ . '/includes/admin.php';
}

/**
 * Registers the front-end assets. They load only on pages that use a widget.
 */
function mulabase_register_assets() {
	wp_register_style( 'mulabase', MULABASE_URL . 'assets/mulabase.css', array(), MULABASE_VERSION );
	wp_register_script(
		'mulabase',
		MULABASE_URL . 'assets/mulabase.js',
		array(),
		MULABASE_VERSION,
		array(
			'in_footer' => true,
			'strategy'  => 'defer',
		)
	);
}
add_action( 'init', 'mulabase_register_assets', 5 );

/**
 * Twice-daily sync, only while the site owner has turned downloads on.
 */
function mulabase_cron_sync() {
	if ( mulabase_connected() ) {
		mulabase_sync();
	}
}
add_action( 'mulabase_sync_event', 'mulabase_cron_sync' );

/**
 * On activation nothing is downloaded. The plugin contacts Mulabase only after
 * an administrator clicks "Download the data" on the Mulabase screen.
 * If downloads were turned on before (reactivation), the schedule comes back.
 */
function mulabase_activate() {
	if ( mulabase_connected() ) {
		mulabase_schedule();
	}
}
register_activation_hook( __FILE__, 'mulabase_activate' );

/**
 * On deactivation: stop the sync. Settings and data stay until the plugin is deleted.
 */
function mulabase_deactivate() {
	wp_clear_scheduled_hook( 'mulabase_sync_event' );
}
register_deactivation_hook( __FILE__, 'mulabase_deactivate' );
