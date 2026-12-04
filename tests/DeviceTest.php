<?php
/**
 * Removing a device's access and ordering a remote erase.
 *
 * @package Pressdock
 */

use Pressdock\Admin\Devices;

/**
 * Tests for Pressdock\Admin\Devices.
 */
class DeviceTest extends Pdock_Test_Case {

	/**
	 * Application Password (plain) of the test device.
	 *
	 * @var string
	 */
	private $password;

	/**
	 * Its uuid, the device key.
	 *
	 * @var string
	 */
	private $key;

	/**
	 * Register one device of the administrator.
	 *
	 * @return void
	 */
	public function set_up() {
		parent::set_up();
		delete_option( Devices::WIPES );
		list( $this->password, $item ) = WP_Application_Passwords::create_new_application_password( $this->admin_id, array( 'name' => 'Laptop' ) );

		$this->key = $item['uuid'];
		update_option(
			Devices::OPTION,
			array(
				$this->key => array(
					'name'      => 'Laptop',
					'user_id'   => $this->admin_id,
					'last_pull' => '2026-01-01 00:00:00',
					'last_push' => '',
				),
			),
			false
		);
	}

	/**
	 * Clean the request globals.
	 *
	 * @return void
	 */
	public function tear_down() {
		unset( $_SERVER['PHP_AUTH_USER'], $_SERVER['PHP_AUTH_PW'], $_GET['erased'], $GLOBALS['wp']->query_vars['rest_route'] );
		parent::tear_down();
	}

	/**
	 * What a signed-out request with these credentials is answered.
	 *
	 * @param string $password Password.
	 * @param string $route    REST route.
	 * @param string $login    Login, default the administrator's.
	 * @return WP_Error|null|true
	 */
	private function knock( $password, $route = '/pressdock/v1/handshake', $login = '' ) {
		$_SERVER['PHP_AUTH_USER'] = $login ? $login : get_userdata( $this->admin_id )->user_login;
		$_SERVER['PHP_AUTH_PW']   = $password;

		$GLOBALS['wp']->query_vars['rest_route'] = $route;
		wp_set_current_user( 0 );
		$answer = apply_filters( 'rest_authentication_errors', null );
		wp_set_current_user( $this->admin_id );
		return $answer;
	}

	/**
	 * Plain revoke removes the password and gives no erase order.
	 */
	public function test_revoke_only_removes_access() {
		$this->assertSame( 'active', Devices::state( $this->key, $this->admin_id ) );
		$this->assertTrue( Devices::revoke( $this->key, false ) );
		$this->assertNull( WP_Application_Passwords::get_user_application_password( $this->admin_id, $this->key ) );
		$this->assertSame( 'revoked', Devices::state( $this->key, $this->admin_id ) );
		$this->assertNotWPError( $this->knock( $this->password ) );
	}

	/**
	 * Revoke and erase: the order reaches only the holder of the deleted password, on our routes.
	 */
	public function test_erase_order_reaches_only_that_device() {
		$this->assertTrue( Devices::revoke( $this->key, true ) );
		$this->assertNull( WP_Application_Passwords::get_user_application_password( $this->admin_id, $this->key ) );

		$other = self::factory()->user->create_and_get();
		$this->assertNotWPError( $this->knock( 'wrong password' ) );
		$this->assertNotWPError( $this->knock( $this->password, '/wp/v2/posts' ) );
		$this->assertNotWPError( $this->knock( $this->password, '/pressdock/v1x/handshake' ) );
		$this->assertNotWPError( $this->knock( $this->password, '/pressdock/v1/handshake', $other->user_login ) );
		$this->assertSame( 'wipe_pending', Devices::state( $this->key, $this->admin_id ) );

		// The app may send the password with or without spaces.
		$answer = $this->knock( WP_Application_Passwords::chunk_password( $this->password ) );
		$this->assertWPError( $answer );
		$this->assertSame( 'pdock_device_wipe', $answer->get_error_code() );
		$this->assertSame( 401, $answer->get_error_data()['status'] );
		$this->assertSame( 'wipe_sent', Devices::state( $this->key, $this->admin_id ) );
		$this->assertWPError( Devices::cancel_wipe( $this->key ) );

		$_GET['erased'] = '1';
		$this->assertWPError( $this->knock( $this->password ) );
		$this->assertSame( 'erased', Devices::state( $this->key, $this->admin_id ) );
	}

	/**
	 * The order still arrives when the user was deleted afterwards.
	 */
	public function test_erase_order_survives_user_deletion() {
		$user = self::factory()->user->create_and_get( array( 'role' => 'editor' ) );
		list( $password, $item ) = WP_Application_Passwords::create_new_application_password( $user->ID, array( 'name' => 'Phone' ) );

		$devices                  = Devices::all();
		$devices[ $item['uuid'] ] = array_merge( $devices[ $this->key ], array( 'user_id' => $user->ID ) );
		update_option( Devices::OPTION, $devices, false );
		$this->assertTrue( Devices::revoke( $item['uuid'], true ) );
		wp_delete_user( $user->ID );
		$this->assertWPError( $this->knock( $password, '/pressdock/v1/handshake', $user->user_login ) );
	}

	/**
	 * A waiting order can be cancelled; access stays removed.
	 */
	public function test_cancel_waiting_erase() {
		Devices::revoke( $this->key, true );
		$this->assertTrue( Devices::cancel_wipe( $this->key ) );
		$this->assertSame( 'revoked', Devices::state( $this->key, $this->admin_id ) );
		$this->assertNotWPError( $this->knock( $this->password ) );
	}

	/**
	 * No erase order over plain HTTP, and none for a signed-in request.
	 */
	public function test_no_order_when_insecure_or_signed_in() {
		Devices::revoke( $this->key, true );
		$_SERVER['PHP_AUTH_USER'] = get_userdata( $this->admin_id )->user_login;
		$_SERVER['PHP_AUTH_PW']   = $this->password;

		$GLOBALS['wp']->query_vars['rest_route'] = '/pressdock/v1/handshake';
		$this->assertNotWPError( apply_filters( 'rest_authentication_errors', null ) );

		if ( 'local' !== wp_get_environment_type() ) {
			unset( $_SERVER['HTTPS'] );
			$this->assertNotWPError( $this->knock( $this->password ) );
		}
	}

	/**
	 * Only administrators may remove devices; unknown devices are refused.
	 */
	public function test_permissions() {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$this->assertWPError( Devices::revoke( $this->key, true ) );
		wp_set_current_user( $this->admin_id );
		$this->assertSame( 'active', Devices::state( $this->key, $this->admin_id ) );
		$this->assertWPError( Devices::revoke( 'session-' . $this->admin_id, false ) );
		$this->assertWPError( Devices::revoke( wp_generate_uuid4(), true ) );
	}
}
