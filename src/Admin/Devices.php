<?php
/**
 * "Connected devices": last pull and push per application password, access removal and remote erase.
 *
 * @package Pressdock
 */

namespace Pressdock\Admin;

use Pressdock\Rest\Controller;
use WP_Application_Passwords;
use WP_Error;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Stored in the pdock_devices option (autoload off). No IP addresses are kept.
 *
 * Remote erase: revoking deletes the Application Password, so the device can no longer sign in and could
 * not be told anything either. For "revoke and erase" the hash of the deleted password is therefore kept in
 * pdock_wipes. It never signs anyone in; it only lets us recognise that device and answer
 * `pdock_device_wipe`, on which the app deletes its local copy.
 */
final class Devices {

	const OPTION = 'pdock_devices';
	const WIPES  = 'pdock_wipes';
	const MAX    = 50;

	/**
	 * Record a request from the current user.
	 *
	 * @param string $kind pull|push.
	 * @return void
	 */
	public static function log( $kind ) {
		$user_id = get_current_user_id();
		if ( $user_id < 1 ) {
			return;
		}

		$name = __( 'Browser session', 'pressdock' );
		$key  = 'session-' . $user_id;
		if ( function_exists( 'rest_get_authenticated_app_password' ) ) {
			$uuid = rest_get_authenticated_app_password();
			if ( $uuid ) {
				$key  = $uuid;
				$item = \WP_Application_Passwords::get_user_application_password( $user_id, $uuid );
				$name = is_array( $item ) && ! empty( $item['name'] ) ? $item['name'] : __( 'Application Password', 'pressdock' );
			}
		}

		$list = get_option( self::OPTION, array() );
		$list = is_array( $list ) ? $list : array();

		$entry = isset( $list[ $key ] ) && is_array( $list[ $key ] ) ? $list[ $key ] : array(
			'last_pull' => '',
			'last_push' => '',
		);

		$entry['name']    = sanitize_text_field( $name );
		$entry['user_id'] = $user_id;
		$entry[ 'pull' === $kind ? 'last_pull' : 'last_push' ] = gmdate( 'Y-m-d H:i:s' );
		$list[ $key ] = $entry;

		if ( count( $list ) > self::MAX ) {
			uasort(
				$list,
				static function ( $a, $b ) {
					return strcmp( max( $b['last_pull'], $b['last_push'] ), max( $a['last_pull'], $a['last_push'] ) );
				}
			);
			$list = array_slice( $list, 0, self::MAX, true );
		}

		update_option( self::OPTION, $list, false );
	}

	/**
	 * All devices.
	 *
	 * @return array
	 */
	public static function all() {
		$list = get_option( self::OPTION, array() );
		return is_array( $list ) ? $list : array();
	}

	/**
	 * Erase orders, keyed by Application Password uuid.
	 *
	 * @return array
	 */
	private static function wipes() {
		$list = get_option( self::WIPES, array() );
		return is_array( $list ) ? $list : array();
	}

	/**
	 * Access state of a device.
	 *
	 * @param string $key     Device key (Application Password uuid, or session-N).
	 * @param int    $user_id Owner.
	 * @return string session|active|revoked|wipe_pending|wipe_sent|erased
	 */
	public static function state( $key, $user_id ) {
		if ( 0 === strpos( $key, 'session-' ) ) {
			return 'session';
		}
		if ( WP_Application_Passwords::get_user_application_password( $user_id, $key ) ) {
			return 'active';
		}
		$wipes = self::wipes();
		if ( ! isset( $wipes[ $key ] ) ) {
			return 'revoked';
		}
		if ( '' !== $wipes[ $key ]['erased_at'] ) {
			return 'erased';
		}
		return '' !== $wipes[ $key ]['sent_at'] ? 'wipe_sent' : 'wipe_pending';
	}

	/**
	 * Whether the current user may remove this device's access. The per-user check matters on multisite,
	 * where Application Passwords belong to the network user, not to this site.
	 *
	 * @param string $key     Device key.
	 * @param int    $user_id Owner.
	 * @return bool
	 */
	public static function can_manage( $key, $user_id ) {
		return current_user_can( 'manage_options' ) && current_user_can( 'delete_app_password', $user_id, $key );
	}

	/**
	 * Delete a device's Application Password, optionally ordering the app to erase its local data.
	 *
	 * @param string $key  Application Password uuid.
	 * @param bool   $wipe Also order the erase.
	 * @return true|WP_Error
	 */
	public static function revoke( $key, $wipe ) {
		$devices = self::all();
		$user_id = isset( $devices[ $key ]['user_id'] ) ? (int) $devices[ $key ]['user_id'] : 0;
		$item    = $user_id ? WP_Application_Passwords::get_user_application_password( $user_id, $key ) : null;
		if ( ! is_array( $item ) ) {
			return new WP_Error( 'pdock_unknown_device', __( 'This device has no access to remove.', 'pressdock' ) );
		}
		if ( ! self::can_manage( $key, $user_id ) ) {
			return new WP_Error( 'pdock_forbidden', __( 'You do not have permission to do this.', 'pressdock' ) );
		}

		if ( $wipe ) {
			// First the order, then the password: a device that asks in between is never just "signed out".
			$user          = get_userdata( $user_id );
			$wipes         = self::wipes();
			$wipes[ $key ] = array(
				'user_id'      => $user_id,
				'login'        => $user ? $user->user_login : '',
				'hash'         => $item['password'],
				'requested_at' => gmdate( 'Y-m-d H:i:s' ),
				'sent_at'      => '',
				'erased_at'    => '',
			);
			update_option( self::WIPES, array_slice( $wipes, -self::MAX, null, true ), false );
		}

		$deleted = WP_Application_Passwords::delete_application_password( $user_id, $key );
		if ( is_wp_error( $deleted ) ) {
			if ( $wipe ) {
				self::forget_wipe( $key );
			}
			return $deleted;
		}
		return true;
	}

	/**
	 * Withdraw an erase order the device has not received yet. Its access stays removed.
	 *
	 * @param string $key Application Password uuid.
	 * @return true|WP_Error
	 */
	public static function cancel_wipe( $key ) {
		$wipes = self::wipes();
		if ( ! isset( $wipes[ $key ] ) || '' !== $wipes[ $key ]['sent_at'] ) {
			return new WP_Error( 'pdock_too_late', __( 'The device already received the erase order.', 'pressdock' ) );
		}
		if ( ! self::can_manage( $key, (int) $wipes[ $key ]['user_id'] ) ) {
			return new WP_Error( 'pdock_forbidden', __( 'You do not have permission to do this.', 'pressdock' ) );
		}
		self::forget_wipe( $key );
		return true;
	}

	/**
	 * Drop an erase order.
	 *
	 * @param string $key Application Password uuid.
	 * @return void
	 */
	private static function forget_wipe( $key ) {
		$wipes = self::wipes();
		unset( $wipes[ $key ] );
		update_option( self::WIPES, $wipes, false );
	}

	/**
	 * Answer a revoked device with its erase order. Hooked to rest_authentication_errors after core.
	 *
	 * Runs only for requests to our namespace that failed to sign in, and only the holder of the deleted
	 * password can get this answer.
	 *
	 * @param WP_Error|null|true $result Authentication result so far.
	 * @return WP_Error|null|true
	 */
	public static function answer_revoked_device( $result ) {
		if ( is_user_logged_in() || ! isset( $_SERVER['PHP_AUTH_USER'], $_SERVER['PHP_AUTH_PW'] ) || ! Controller::transport_ok() ) {
			return $result;
		}
		$route = isset( $GLOBALS['wp']->query_vars['rest_route'] ) ? (string) $GLOBALS['wp']->query_vars['rest_route'] : '';
		if ( 0 !== strpos( ltrim( $route, '/' ) . '/', Controller::NAMESPACE_ . '/' ) ) {
			return $result;
		}
		$wipes = self::wipes();
		if ( array() === $wipes ) {
			return $result;
		}

		$login    = sanitize_text_field( wp_unslash( $_SERVER['PHP_AUTH_USER'] ) );
		$password = preg_replace( '/[^a-z\d]/i', '', (string) $_SERVER['PHP_AUTH_PW'] ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- letters and digits only, as core does.
		$user     = get_user_by( 'login', $login );
		if ( ! $user && is_email( $login ) ) {
			$user = get_user_by( 'email', $login );
		}

		foreach ( $wipes as $key => $wipe ) {
			// The login is compared too, so the order still reaches the device when the user was deleted.
			$same_user = ( $user && (int) $user->ID === (int) $wipe['user_id'] ) || 0 === strcasecmp( $login, $wipe['login'] );
			if ( ! $same_user || ! self::check_password( $password, $wipe['hash'] ) ) {
				continue;
			}
			// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- authenticated by the revoked password.
			$field = isset( $_GET['erased'] ) ? 'erased_at' : 'sent_at';
			if ( '' === $wipe[ $field ] ) {
				$now                     = gmdate( 'Y-m-d H:i:s' );
				$wipes[ $key ][ $field ] = $now;
				if ( '' === $wipes[ $key ]['sent_at'] ) {
					$wipes[ $key ]['sent_at'] = $now;
				}
				update_option( self::WIPES, $wipes, false );
			}
			return new WP_Error(
				'pdock_device_wipe',
				__( 'An administrator removed this device and asked it to erase its local copy of the data.', 'pressdock' ),
				array( 'status' => 401 )
			);
		}
		return $result;
	}

	/**
	 * Check a password against a stored Application Password hash.
	 *
	 * @param string $password Plain password.
	 * @param string $hash     Stored hash.
	 * @return bool
	 */
	private static function check_password( $password, $hash ) {
		// WordPress 6.8 changed the hash format and added this method.
		return method_exists( 'WP_Application_Passwords', 'check_password' )
			? WP_Application_Passwords::check_password( $password, $hash )
			: wp_check_password( $password, $hash );
	}
}
