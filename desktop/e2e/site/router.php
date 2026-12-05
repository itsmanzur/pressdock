<?php
/**
 * Router for PHP's built-in server: real files as they are, everything else through WordPress.
 * php -S 127.0.0.1:8098 -t <wordpress> e2e/site/router.php
 *
 * @package Pressdock
 */

$pdock_root = $_SERVER['DOCUMENT_ROOT'];
$pdock_path = (string) parse_url( $_SERVER['REQUEST_URI'], PHP_URL_PATH );
$pdock_file = $pdock_root . $pdock_path;
if ( '/' !== $pdock_path && ( is_file( $pdock_file ) || is_file( rtrim( $pdock_file, '/' ) . '/index.php' ) ) ) {
	return false;
}
$_SERVER['SCRIPT_NAME']     = '/index.php';
$_SERVER['PHP_SELF']        = '/index.php';
$_SERVER['SCRIPT_FILENAME'] = $pdock_root . '/index.php';
chdir( $pdock_root );
require $pdock_root . '/index.php';
