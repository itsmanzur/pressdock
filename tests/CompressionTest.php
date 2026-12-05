<?php
/**
 * Gzip of the plugin's own API responses.
 *
 * @package Pressdock
 */

use Pressdock\Rest\Compression;

/**
 * Tests for Pressdock\Rest\Compression.
 */
class CompressionTest extends Pdock_Test_Case {

	/**
	 * A GET request to a Pressdock route that accepts gzip.
	 *
	 * @param string $route    Route.
	 * @param string $encoding Accept-Encoding header.
	 * @return WP_REST_Request
	 */
	private function request( $route = '/pressdock/v1/pull', $encoding = 'gzip, deflate, br' ) {
		$request = new WP_REST_Request( 'GET', $route );
		$request->set_header( 'Accept-Encoding', $encoding );
		return $request;
	}

	/**
	 * Reading Accept-Encoding, with q values.
	 */
	public function test_accepts_gzip() {
		$this->assertTrue( Compression::accepts_gzip( 'gzip, deflate, br' ) );
		$this->assertTrue( Compression::accepts_gzip( 'br;q=1.0, gzip;q=0.8' ) );
		$this->assertTrue( Compression::accepts_gzip( 'x-gzip' ) );
		$this->assertFalse( Compression::accepts_gzip( 'gzip;q=0' ) );
		$this->assertFalse( Compression::accepts_gzip( 'br, deflate' ) );
		$this->assertFalse( Compression::accepts_gzip( '' ) );
		$this->assertFalse( Compression::accepts_gzip( 'identity' ) );
	}

	/**
	 * Only GET requests to Pressdock routes, asking for gzip, without options that change the printed body.
	 */
	public function test_wanted() {
		$this->assertTrue( Compression::wanted( $this->request() ) );
		$this->assertFalse( Compression::wanted( $this->request( '/pressdock/v1/pull', 'br' ) ) );
		$this->assertFalse( Compression::wanted( $this->request( '/wp/v2/posts' ) ) );
		$this->assertFalse( Compression::wanted( new WP_REST_Request( 'POST', '/pressdock/v1/push' ) ) );

		$jsonp = $this->request();
		$jsonp->set_param( '_jsonp', 'cb' );
		$this->assertFalse( Compression::wanted( $jsonp ) );

		add_filter( 'pressdock_gzip_responses', '__return_false' );
		$this->assertFalse( Compression::wanted( $this->request() ) );
		remove_filter( 'pressdock_gzip_responses', '__return_false' );
	}

	/**
	 * A large pull body is gzip of exactly the JSON WordPress would send; a small one is left alone.
	 */
	public function test_body_is_gzip_of_the_json() {
		self::factory()->post->create_many( 30, array( 'post_status' => 'draft', 'post_content' => str_repeat( 'Lorem ipsum dolor sit amet. ', 20 ) ) );
		$request = $this->request();
		$request->set_param( 'entity', 'post' );
		$request->set_param( 'limit', 500 );
		$server   = rest_get_server();
		$response = rest_ensure_response( $server->dispatch( $request ) );
		$this->assertSame( 200, $response->get_status() );

		$body = Compression::compressed_body( $response, $request, $server );
		$this->assertIsString( $body );
		$json = wp_json_encode( $server->response_to_data( $response, false ) );
		$this->assertSame( $json, gzdecode( $body ) );
		$this->assertLessThan( strlen( $json ) / 3, strlen( $body ) );

		$small = new WP_REST_Response( array( 'ok' => true ) );
		$this->assertNull( Compression::compressed_body( $small, $request, $server ) );
	}
}
