<?php
/**
 * Removes everything the plugin stored when it's deleted.
 *
 * @package Mulabase
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'mulabase_settings' );
delete_option( 'mulabase_data' );
delete_option( 'mulabase_sync_error' );
delete_option( 'mulabase_connected' );
delete_transient( 'mulabase_sync_lock' );
wp_clear_scheduled_hook( 'mulabase_sync_event' );
