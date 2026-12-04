<?php
/**
 * Admin: the Mulabase screen (status, builder with live preview, settings).
 *
 * @package Mulabase
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Menu entry. The icon is the coin mark as a monochrome SVG, so WordPress can tint it.
 */
function mulabase_admin_menu() {
	$icon = 'data:image/svg+xml;base64,' . base64_encode( // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="black" fill-rule="evenodd" d="M16 2a14 14 0 1 1 0 28a14 14 0 1 1 0-28ZM8.9 15A4.2 4.5 0 0 1 16 11.75A4.2 4.5 0 0 1 23.1 15V21A1.3 1.3 0 0 1 20.5 21V15A1.6 1.9 0 0 0 17.3 15V21A1.3 1.3 0 0 1 14.7 21V15A1.6 1.9 0 0 0 11.5 15V21A1.3 1.3 0 0 1 8.9 21Z"/></svg>'
	);
	add_menu_page( __( 'Mulabase', 'mulabase' ), __( 'Mulabase', 'mulabase' ), 'manage_options', 'mulabase', 'mulabase_admin_page', $icon, 81 );
}
add_action( 'admin_menu', 'mulabase_admin_menu' );

/**
 * "Settings" link on the Plugins screen.
 *
 * @param array $links Links.
 * @return array
 */
function mulabase_action_links( $links ) {
	array_unshift( $links, '<a href="' . esc_url( admin_url( 'admin.php?page=mulabase' ) ) . '">' . esc_html__( 'Settings', 'mulabase' ) . '</a>' );
	return $links;
}
add_filter( 'plugin_action_links_' . plugin_basename( MULABASE_FILE ), 'mulabase_action_links' );

/**
 * Settings registration.
 */
function mulabase_register_settings() {
	register_setting(
		'mulabase',
		'mulabase_settings',
		array(
			'type'              => 'array',
			'sanitize_callback' => 'mulabase_sanitize_settings',
			'default'           => array(),
		)
	);
}
add_action( 'admin_init', 'mulabase_register_settings' );

/**
 * Sanitizes the settings form.
 *
 * @param mixed $in Submitted values.
 * @return array
 */
function mulabase_sanitize_settings( $in ) {
	$in = is_array( $in ) ? $in : array();
	return array(
		'country'   => isset( $in['country'] ) ? sanitize_key( $in['country'] ) : 'ke',
		'accent'    => isset( $in['accent'] ) && preg_match( '/^#[0-9a-f]{6}$/i', $in['accent'] ) ? strtolower( $in['accent'] ) : '#11794a',
		'theme'     => isset( $in['theme'] ) && in_array( $in['theme'], array( 'light', 'dark', 'auto' ), true ) ? $in['theme'] : 'light',
		'credit'    => ! empty( $in['credit'] ),
		'highlight' => ! empty( $in['highlight'] ),
	);
}

/**
 * "Sync now" button.
 */
function mulabase_handle_sync() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'You are not allowed to do that.', 'mulabase' ) );
	}
	check_admin_referer( 'mulabase_sync' );
	$r = mulabase_sync();
	wp_safe_redirect( add_query_arg( 'mulabase_synced', is_wp_error( $r ) ? '0' : '1', admin_url( 'admin.php?page=mulabase' ) ) );
	exit;
}
add_action( 'admin_post_mulabase_sync', 'mulabase_handle_sync' );

/**
 * "Download the data" button: the administrator's explicit go-ahead to contact
 * Mulabase. Turns on the twice-daily sync and downloads straight away.
 */
function mulabase_handle_connect() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'You are not allowed to do that.', 'mulabase' ) );
	}
	check_admin_referer( 'mulabase_connect' );
	update_option( 'mulabase_connected', 1, false );
	mulabase_schedule();
	$r = mulabase_sync();
	wp_safe_redirect( add_query_arg( 'mulabase_synced', is_wp_error( $r ) ? '0' : '1', admin_url( 'admin.php?page=mulabase' ) ) );
	exit;
}
add_action( 'admin_post_mulabase_connect', 'mulabase_handle_connect' );

/**
 * "Stop downloading" link: turns the sync off. The last copy stays so widgets keep working.
 */
function mulabase_handle_disconnect() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'You are not allowed to do that.', 'mulabase' ) );
	}
	check_admin_referer( 'mulabase_disconnect' );
	delete_option( 'mulabase_connected' );
	wp_clear_scheduled_hook( 'mulabase_sync_event' );
	wp_safe_redirect( admin_url( 'admin.php?page=mulabase' ) );
	exit;
}
add_action( 'admin_post_mulabase_disconnect', 'mulabase_handle_disconnect' );

/**
 * On the Plugins screen only: a notice pointing to the Mulabase screen until
 * downloads are turned on.
 */
function mulabase_setup_notice() {
	$screen = get_current_screen();
	if ( ! $screen || 'plugins' !== $screen->id || mulabase_connected() || ! current_user_can( 'manage_options' ) ) {
		return;
	}
	printf(
		'<div class="notice notice-info"><p>%s <a href="%s">%s</a></p></div>',
		esc_html__( 'Mulabase needs your OK before it downloads the rates it shows.', 'mulabase' ),
		esc_url( admin_url( 'admin.php?page=mulabase' ) ),
		esc_html__( 'Set it up', 'mulabase' )
	);
}
add_action( 'admin_notices', 'mulabase_setup_notice' );

/**
 * Live preview for the builder: renders one shortcode.
 */
function mulabase_ajax_preview() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_send_json_error( null, 403 );
	}
	check_ajax_referer( 'mulabase_preview' );
	$allowed = array( 'mulabase_take_home', 'mulabase_mobile_money', 'mulabase_calculator', 'mulabase_fee_table', 'mulabase_rates', 'mulabase_value' );
	$tag     = isset( $_POST['tag'] ) ? sanitize_key( wp_unslash( $_POST['tag'] ) ) : '';
	if ( ! in_array( $tag, $allowed, true ) ) {
		wp_send_json_error( null, 400 );
	}
	$atts = array();
	foreach ( array( 'country', 'countries', 'slug', 'amount', 'gross', 'title', 'type', 'transaction', 'indicator', 'indicators', 'columns' ) as $k ) {
		if ( isset( $_POST[ $k ] ) && '' !== $_POST[ $k ] ) {
			$atts[ $k ] = sanitize_text_field( wp_unslash( $_POST[ $k ] ) );
		}
	}
	$fn = 'mulabase_sc_' . substr( $tag, strlen( 'mulabase_' ) );
	wp_send_json_success( array( 'html' => call_user_func( $fn, $atts ) ) );
}
add_action( 'wp_ajax_mulabase_preview', 'mulabase_ajax_preview' );

/**
 * Assets for the Mulabase screen only.
 *
 * @param string $hook Current screen.
 */
function mulabase_admin_assets( $hook ) {
	if ( 'toplevel_page_mulabase' !== $hook ) {
		return;
	}
	wp_enqueue_style( 'mulabase-admin', MULABASE_URL . 'assets/admin.css', array(), MULABASE_VERSION );
	mulabase_enqueue_widget( array_values( mulabase_data()['calculators'] ) );
	wp_add_inline_script( 'mulabase', 'window.MulabaseData.editor=true;', 'before' );
	wp_enqueue_script( 'mulabase-admin', MULABASE_URL . 'assets/admin.js', array( 'mulabase' ), MULABASE_VERSION, true );
	wp_localize_script(
		'mulabase-admin',
		'MulabaseAdmin',
		array(
			'ajax'   => admin_url( 'admin-ajax.php' ),
			'nonce'  => wp_create_nonce( 'mulabase_preview' ),
			'copied' => __( 'Copied', 'mulabase' ),
			'copy'   => __( 'Copy', 'mulabase' ),
			'feeFor' => __( 'Fee for', 'mulabase' ),
		)
	);
}
add_action( 'admin_enqueue_scripts', 'mulabase_admin_assets' );

/**
 * Human time since the last sync.
 *
 * @param int $ts Timestamp.
 * @return string
 */
function mulabase_since( $ts ) {
	/* translators: %s: time, e.g. "2 hours". */
	return $ts ? sprintf( __( '%s ago', 'mulabase' ), human_time_diff( $ts ) ) : __( 'never', 'mulabase' );
}

/**
 * The Mulabase screen.
 */
function mulabase_admin_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$data   = mulabase_data();
	$s      = mulabase_settings();
	$calcs  = $data['calculators'];
	$paye   = mulabase_main_calculators( 'income-tax' );
	$momo   = mulabase_main_calculators( 'tariff' );
	$error  = get_option( 'mulabase_sync_error', '' );
	$synced = isset( $_GET['mulabase_synced'] ) ? sanitize_key( wp_unslash( $_GET['mulabase_synced'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
	$others = array_filter(
		$calcs,
		function ( $c ) {
			return in_array( $c['type'], array( 'loan', 'savings', 'dividend', 'bank-fees' ), true );
		}
	);
	$fresh  = 0;
	foreach ( $calcs as $c ) {
		$fresh = max( $fresh, $c['verifiedAt'] ? strtotime( $c['verifiedAt'] ) : 0 );
	}
	$opt = function ( $value, $label, $current ) {
		return '<option value="' . esc_attr( $value ) . '"' . selected( $value, $current, false ) . '>' . esc_html( $label ) . '</option>';
	};
	?>
	<div class="spw-wrap">
		<div class="spw-brand">
			<img src="<?php echo esc_url( MULABASE_URL . 'assets/mulabase-mark.svg' ); ?>" width="34" height="34" alt="" />
			<span class="spw-word">Mulabase</span>
			<a class="spw-link" href="https://mulabase.com/developers/" target="_blank" rel="noopener"><?php esc_html_e( 'About the data', 'mulabase' ); ?> ↗</a>
		</div>

		<?php if ( '1' === $synced ) : ?>
			<div class="spw-flash"><?php esc_html_e( 'Synced. Your widgets now show the latest rates.', 'mulabase' ); ?></div>
		<?php elseif ( '0' === $synced || $error ) : ?>
			<div class="spw-flash spw-flash-bad">
				<?php
				/* translators: %s: error message. */
				echo esc_html( sprintf( __( "Couldn't reach Mulabase: %s Your widgets keep using the last good copy.", 'mulabase' ), $error ) );
				?>
			</div>
		<?php endif; ?>

		<?php if ( ! mulabase_connected() ) : ?>
			<div class="spw-card spw-consent">
				<h2><?php esc_html_e( 'One step before you start', 'mulabase' ); ?></h2>
				<p><?php esc_html_e( 'Mulabase widgets show tax bands, mobile money tariffs and central bank rates that this plugin downloads from the Mulabase Open Data API (mulabase.com). Nothing has been downloaded yet.', 'mulabase' ); ?></p>
				<ul>
					<li><?php esc_html_e( 'Downloaded: calculator rules, the list of countries and central bank figures.', 'mulabase' ); ?></li>
					<li><?php esc_html_e( 'When: now, then twice a day, and whenever you click Sync now.', 'mulabase' ); ?></li>
					<li><?php esc_html_e( "Sent: an ordinary HTTPS request from your server, which includes your server's IP address and WordPress's standard user agent (with your site's address). Nothing about your visitors is ever sent.", 'mulabase' ); ?></li>
				</ul>
				<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
					<input type="hidden" name="action" value="mulabase_connect" />
					<?php wp_nonce_field( 'mulabase_connect' ); ?>
					<button class="spw-btn" type="submit"><?php esc_html_e( 'Download the data', 'mulabase' ); ?></button>
					<a class="spw-link" href="https://mulabase.com/privacy-policy/" target="_blank" rel="noopener"><?php esc_html_e( 'Privacy policy', 'mulabase' ); ?> ↗</a>
					<a class="spw-link" href="https://mulabase.com/terms-of-use/" target="_blank" rel="noopener"><?php esc_html_e( 'Terms of use', 'mulabase' ); ?> ↗</a>
				</form>
			</div>
		<?php endif; ?>

		<div class="spw-card spw-hero">
			<div class="spw-hero-text">
				<span class="spw-pill"><?php esc_html_e( 'Live African money data', 'mulabase' ); ?></span>
				<h1><?php esc_html_e( 'Calculators and figures that', 'mulabase' ); ?> <span class="spw-hl"><?php esc_html_e( 'never go out of date', 'mulabase' ); ?></span></h1>
				<p><?php esc_html_e( 'PAYE take-home pay, mobile money charges, fee tables, loans, savings and central bank rates for 12 African countries. When a tax band or a tariff changes, every widget and figure on your site updates by itself.', 'mulabase' ); ?></p>
			</div>
			<div class="spw-stats">
				<div class="spw-stat"><b><?php echo esc_html( number_format_i18n( count( $calcs ) ) ); ?></b><span><?php esc_html_e( 'calculators', 'mulabase' ); ?></span></div>
				<div class="spw-stat"><b><?php echo esc_html( number_format_i18n( count( array_diff( array_keys( $data['countries'] ), array( 'africa' ) ) ) ) ); ?></b><span><?php esc_html_e( 'countries', 'mulabase' ); ?></span></div>
				<div class="spw-stat"><b><?php echo esc_html( $fresh ? date_i18n( 'j M', $fresh ) : '—' ); ?></b><span><?php esc_html_e( 'latest rate check', 'mulabase' ); ?></span></div>
				<form class="spw-sync" method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
					<input type="hidden" name="action" value="mulabase_sync" />
					<?php wp_nonce_field( 'mulabase_sync' ); ?>
					<span>
						<?php
						/* translators: %s: e.g. "2 hours ago". */
						echo esc_html( sprintf( __( 'Synced %s', 'mulabase' ), mulabase_since( (int) $data['synced'] ) ) );
						?>
					</span>
					<?php if ( mulabase_connected() ) : ?>
						<button class="spw-btn spw-btn-ghost" type="submit"><?php esc_html_e( 'Sync now', 'mulabase' ); ?></button>
						<a class="spw-stop" href="<?php echo esc_url( wp_nonce_url( admin_url( 'admin-post.php?action=mulabase_disconnect' ), 'mulabase_disconnect' ) ); ?>"><?php esc_html_e( 'Stop downloading', 'mulabase' ); ?></a>
					<?php endif; ?>
				</form>
			</div>
		</div>

		<div class="spw-card spw-builder">
			<div class="spw-section-head">
				<h2><?php esc_html_e( 'Add a widget', 'mulabase' ); ?></h2>
				<p><?php esc_html_e( 'Pick what to show, copy the shortcode into any post or page, or use the Mulabase blocks in the block editor.', 'mulabase' ); ?></p>
			</div>
			<div class="spw-builder-grid">
				<div class="spw-controls" id="spw-controls">
					<label><span><?php esc_html_e( 'What to show', 'mulabase' ); ?></span>
						<select data-k="tag">
							<option value="mulabase_take_home"><?php esc_html_e( 'Take-home pay calculator', 'mulabase' ); ?></option>
							<option value="mulabase_mobile_money"><?php esc_html_e( 'Mobile money fee calculator', 'mulabase' ); ?></option>
							<option value="mulabase_fee_table"><?php esc_html_e( 'Mobile money fee table', 'mulabase' ); ?></option>
							<option value="mulabase_rates"><?php esc_html_e( 'Central bank rates and inflation', 'mulabase' ); ?></option>
							<option value="mulabase_calculator"><?php esc_html_e( 'Loan, savings, SACCO or bank fee calculator', 'mulabase' ); ?></option>
							<option value="mulabase_value"><?php esc_html_e( 'One live figure in your text', 'mulabase' ); ?></option>
						</select>
					</label>
					<label data-for="mulabase_take_home"><span><?php esc_html_e( 'Country', 'mulabase' ); ?></span>
						<select data-k="country">
							<?php
							echo $opt( 'all', __( 'All countries (visitor picks)', 'mulabase' ), $s['country'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in $opt.
							foreach ( $paye as $c ) {
								echo $opt( $c['country'], $c['countryName'], $s['country'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							}
							?>
						</select>
					</label>
					<label data-for="mulabase_mobile_money mulabase_fee_table mulabase_value"><span><?php esc_html_e( 'Country', 'mulabase' ); ?></span>
						<select data-k="country">
							<?php
							foreach ( $momo as $c ) {
								echo $opt( $c['country'], $c['countryName'], $s['country'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							}
							?>
						</select>
					</label>
					<label data-for="mulabase_rates"><span><?php esc_html_e( 'Countries', 'mulabase' ); ?></span>
						<input data-k="countries" type="text" placeholder="ke, ug, tz" />
						<em><?php esc_html_e( 'Codes or names. Leave blank for every country.', 'mulabase' ); ?></em>
					</label>
					<label data-for="mulabase_calculator"><span><?php esc_html_e( 'Calculator', 'mulabase' ); ?></span>
						<select data-k="slug">
							<?php
							foreach ( $others as $c ) {
								echo $opt( $c['slug'], $c['countryName'] . ': ' . $c['name'], '' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							}
							?>
						</select>
					</label>
					<label data-for="mulabase_take_home"><span><?php esc_html_e( 'Starting gross pay', 'mulabase' ); ?></span>
						<input data-k="gross" type="text" placeholder="50000" />
					</label>
					<label data-for="mulabase_mobile_money mulabase_value"><span><?php esc_html_e( 'Amount', 'mulabase' ); ?></span>
						<input data-k="amount" type="text" placeholder="2500" />
					</label>
					<label data-for="mulabase_take_home mulabase_mobile_money mulabase_fee_table mulabase_rates mulabase_calculator"><span><?php esc_html_e( 'Title (optional)', 'mulabase' ); ?></span>
						<input data-k="title" type="text" />
					</label>
					<div class="spw-code">
						<code id="spw-shortcode"></code>
						<button class="spw-btn" type="button" id="spw-copy"><?php esc_html_e( 'Copy', 'mulabase' ); ?></button>
					</div>
				</div>
				<div class="spw-preview">
					<div class="spw-preview-label"><?php esc_html_e( 'Live preview', 'mulabase' ); ?></div>
					<div id="spw-preview-box" class="spw-preview-box"></div>
				</div>
			</div>
		</div>

		<div class="spw-columns">
			<div class="spw-card">
				<div class="spw-section-head"><h2><?php esc_html_e( 'Appearance', 'mulabase' ); ?></h2></div>
				<form method="post" action="options.php" class="spw-form">
					<?php settings_fields( 'mulabase' ); ?>
					<label><span><?php esc_html_e( 'Default country', 'mulabase' ); ?></span>
						<select name="mulabase_settings[country]">
							<?php
							foreach ( $paye as $c ) {
								echo $opt( $c['country'], $c['countryName'], $s['country'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							}
							?>
						</select>
						<em><?php esc_html_e( 'Used when a shortcode or block has no country.', 'mulabase' ); ?></em>
					</label>
					<label><span><?php esc_html_e( 'Accent colour', 'mulabase' ); ?></span>
						<input type="color" name="mulabase_settings[accent]" value="<?php echo esc_attr( $s['accent'] ); ?>" />
						<em><?php esc_html_e( 'Pick your brand colour so widgets match your site.', 'mulabase' ); ?></em>
					</label>
					<label><span><?php esc_html_e( 'Colour scheme', 'mulabase' ); ?></span>
						<select name="mulabase_settings[theme]">
							<?php
							echo $opt( 'light', __( 'Light', 'mulabase' ), $s['theme'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo $opt( 'dark', __( 'Dark', 'mulabase' ), $s['theme'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo $opt( 'auto', __( "Follow the visitor's device", 'mulabase' ), $s['theme'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							?>
						</select>
					</label>
					<label class="spw-check"><input type="checkbox" name="mulabase_settings[highlight]" value="1" <?php checked( $s['highlight'] ); ?> />
						<span><?php esc_html_e( 'Highlight live figures in text', 'mulabase' ); ?></span>
					</label>
					<label class="spw-check"><input type="checkbox" name="mulabase_settings[credit]" value="1" <?php checked( $s['credit'] ); ?> />
						<span><?php esc_html_e( 'Show a small "Data: Mulabase" link under widgets', 'mulabase' ); ?></span>
					</label>
					<p class="spw-note"><?php esc_html_e( 'Off unless you turn it on. The data is free under Creative Commons Attribution 4.0, which asks you to credit Mulabase somewhere on your site; this link is the easiest way.', 'mulabase' ); ?></p>
					<button class="spw-btn" type="submit"><?php esc_html_e( 'Save settings', 'mulabase' ); ?></button>
				</form>
			</div>

			<div class="spw-card">
				<div class="spw-section-head"><h2><?php esc_html_e( 'Shortcodes', 'mulabase' ); ?></h2></div>
				<dl class="spw-ref">
					<dt><code>[mulabase_take_home country="ke"]</code></dt>
					<dd><?php esc_html_e( 'Take-home pay calculator. country="all" lets visitors pick.', 'mulabase' ); ?></dd>
					<dt><code>[mulabase_mobile_money country="ke" amount="2500"]</code></dt>
					<dd><?php esc_html_e( 'Mobile money fees for any amount.', 'mulabase' ); ?></dd>
					<dt><code>[mulabase_fee_table country="ke"]</code></dt>
					<dd><?php esc_html_e( 'The full tariff table. Add columns="send,withdraw" to show only some.', 'mulabase' ); ?></dd>
					<dt><code>[mulabase_rates countries="ke,ug,tz"]</code></dt>
					<dd><?php esc_html_e( 'Central bank rate and inflation, with direction of change.', 'mulabase' ); ?></dd>
					<dt><code>[mulabase_calculator slug="kenya-mortgage-loan-calculator"]</code></dt>
					<dd><?php esc_html_e( 'Loans, savings, money market funds, SACCO dividends, PesaLink fees.', 'mulabase' ); ?></dd>
					<dt><code>[mulabase_value type="fee" country="ke" amount="2500"]</code></dt>
					<dd><?php esc_html_e( 'One figure inside a sentence. Also type="rate" indicator="inflation", and type="take-home" or "tax" with gross="50000".', 'mulabase' ); ?></dd>
				</dl>
				<p class="spw-note"><?php esc_html_e( 'Once you turn downloads on, your site fetches the rates from Mulabase twice a day. Visitors never contact Mulabase: everything is calculated on your site and in their browser.', 'mulabase' ); ?></p>
			</div>
		</div>
	</div>
	<?php
}
