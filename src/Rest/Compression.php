<?php
/**
 * Gzip for large Pressdock API responses.
 *
 * @package Pressdock
 */

namespace Pressdock\Rest;

use WP_HTTP_Response;
use WP_REST_Request;
use WP_REST_Server;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * A first pull of a big site is mostly JSON text, which gzip shrinks five to ten times. Many hosts already compress
 * responses; when they do not, the plugin does it for its own GET routes, only when the client asks for gzip.
 * A host that compresses as well sees the Content-Encoding header and leaves the body alone.
 */
final class Compression {

	/** Smaller bodies are sent as they are. */
	const MIN_BYTES = 2048;

	/**
	 * Hooked to rest_pre_serve_request.
	 *
	 * @param bool             $served  Whether the request has already been served.
	 * @param WP_HTTP_Response $result  Result to send to the client.
	 * @param WP_REST_Request  $request Request used to generate the response.
	 * @param WP_REST_Server   $server  Server instance.
	 * @return bool
	 */
	public static function serve( $served, $result, $request, $server ) {
		if ( $served || headers_sent() || ! $result instanceof WP_HTTP_Response ) {
			return $served;
		}
		foreach ( headers_list() as $header ) {
			if ( 0 === stripos( $header, 'content-encoding:' ) ) {
				return $served;
			}
		}
		$body = self::compressed_body( $result, $request, $server );
		if ( null === $body ) {
			return $served;
		}
		header( 'Content-Encoding: gzip' );
		header( 'Vary: Accept-Encoding', false );
		header( 'Content-Length: ' . strlen( $body ) );
		echo $body; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- gzip bytes of a JSON body built by the REST server.
		return true;
	}

	/**
	 * The gzip body for this response, or null when it should go out as usual.
	 *
	 * @param WP_HTTP_Response $result  Result to send to the client.
	 * @param WP_REST_Request  $request Request used to generate the response.
	 * @param WP_REST_Server   $server  Server instance.
	 * @return string|null
	 */
	public static function compressed_body( $result, $request, $server ) {
		if ( ! self::wanted( $request ) ) {
			return null;
		}
		$json = wp_json_encode( $server->response_to_data( $result, false ) );
		if ( ! is_string( $json ) || strlen( $json ) < self::MIN_BYTES ) {
			return null;
		}
		$body = gzencode( $json, 6 );
		return is_string( $body ) ? $body : null;
	}

	/**
	 * Whether this request may get a gzip body from us.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return bool
	 */
	public static function wanted( $request ) {
		if ( ! $request instanceof WP_REST_Request || 'GET' !== $request->get_method() ) {
			return false;
		}
		if ( 0 !== strpos( $request->get_route(), '/' . Controller::NAMESPACE_ . '/' ) ) {
			return false;
		}
		// Options that change how WordPress itself prints the body.
		foreach ( array( '_jsonp', '_envelope', '_embed', '_pretty' ) as $param ) {
			if ( isset( $request[ $param ] ) ) {
				return false;
			}
		}
		if ( ! function_exists( 'gzencode' ) || ini_get( 'zlib.output_compression' ) ) {
			return false;
		}
		/**
		 * Filters whether the plugin gzips its own API responses.
		 *
		 * @param bool            $enabled Default true.
		 * @param WP_REST_Request $request Request.
		 */
		if ( ! apply_filters( 'pressdock_gzip_responses', true, $request ) ) {
			return false;
		}
		return self::accepts_gzip( (string) $request->get_header( 'accept_encoding' ) );
	}

	/**
	 * Whether an Accept-Encoding header allows gzip.
	 *
	 * @param string $header Header value.
	 * @return bool
	 */
	public static function accepts_gzip( $header ) {
		foreach ( explode( ',', strtolower( $header ) ) as $part ) {
			$bits = array_map( 'trim', explode( ';', $part ) );
			if ( 'gzip' !== $bits[0] && 'x-gzip' !== $bits[0] ) {
				continue;
			}
			foreach ( array_slice( $bits, 1 ) as $param ) {
				if ( preg_match( '/^q\s*=\s*([0-9.]+)$/', $param, $m ) ) {
					return (float) $m[1] > 0;
				}
			}
			return true;
		}
		return false;
	}
}
