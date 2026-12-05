#!/usr/bin/env bash
# Fresh WordPress for the end-to-end tests, with this checkout as its Pressdock plugin.
# Needs php, a MySQL server and WP-CLI (`wp`, or set WP_CLI="php /path/wp-cli.phar").
# Writes e2e/.site.json (url, username, application password) for the tests.
#
#   E2E_WP_PATH   where WordPress goes          (default: /tmp/pressdock-e2e-wp)
#   E2E_DB_HOST   MySQL host:port               (default: 127.0.0.1:3306)
#   E2E_DB_USER / E2E_DB_PASS / E2E_DB_NAME     (default: root / empty / pressdock_e2e)
#   E2E_SITE_URL  address the server will use   (default: http://127.0.0.1:8098)
#   E2E_WP_CORE   copy WordPress from this folder instead of downloading it
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
PLUGIN="$(cd "$HERE/../../.." && pwd)"
# Native path for PHP (Git Bash on Windows gives /c/...).
PLUGINS_DIR="$(cd "$PLUGIN/.." && (pwd -W 2>/dev/null || pwd))"
WP_PATH="${E2E_WP_PATH:-/tmp/pressdock-e2e-wp}"
URL="${E2E_SITE_URL:-http://127.0.0.1:8098}"
read -r -a WP <<< "${WP_CLI:-wp}"
# `command`: without WP_CLI the array is just "wp", and a plain call would be this function calling itself forever.
wp() { command "${WP[@]}" --path="$WP_PATH" "$@"; }

if [ "$(basename "$PLUGIN")" != "pressdock" ]; then
	echo "The checkout folder must be named pressdock (it is $(basename "$PLUGIN"))." >&2
	exit 1
fi

rm -rf "$WP_PATH"
mkdir -p "$WP_PATH"
if [ -n "${E2E_WP_CORE:-}" ]; then
	cp -r "$E2E_WP_CORE"/. "$WP_PATH"/
	rm -f "$WP_PATH/wp-config.php"
else
	wp core download --quiet --version="${E2E_WP_VERSION:-latest}"
fi
wp config create --skip-check --dbhost="${E2E_DB_HOST:-127.0.0.1:3306}" --dbuser="${E2E_DB_USER:-root}" \
	--dbpass="${E2E_DB_PASS:-}" --dbname="${E2E_DB_NAME:-pressdock_e2e}" --extra-php <<PHP
// Load plugins from the folder that holds this checkout; only Pressdock is activated.
define( 'WP_PLUGIN_DIR', '$PLUGINS_DIR' );
define( 'WP_ENVIRONMENT_TYPE', 'local' );
PHP
# Empty database (PHP instead of the mysql client, which WP-CLI's db commands need).
DB_HOST="${E2E_DB_HOST:-127.0.0.1:3306}" DB_USER="${E2E_DB_USER:-root}" DB_PASS="${E2E_DB_PASS:-}" DB_NAME="${E2E_DB_NAME:-pressdock_e2e}" php -r '
	list( $host, $port ) = array_pad( explode( ":", getenv( "DB_HOST" ) ), 2, 3306 );
	$db   = new mysqli( $host, getenv( "DB_USER" ), getenv( "DB_PASS" ), "", (int) $port );
	$name = str_replace( "`", "", getenv( "DB_NAME" ) );
	$db->query( "DROP DATABASE IF EXISTS `$name`" );
	$db->query( "CREATE DATABASE `$name`" ) || exit( 1 );
'
wp core install --skip-email --url="$URL" --title="Pressdock E2E" --admin_user=admin \
	--admin_password="e2e-$RANDOM-$RANDOM" --admin_email=admin@example.test
wp rewrite structure '/%postname%/'
wp plugin activate pressdock
# HTTP is fine on 127.0.0.1 once the admin allows it.
wp option update pdock_settings '{"allow_local_http":1}' --format=json
PASSWORD="$(wp user application-password create admin "E2E tests" --porcelain)"

printf '{"url":"%s","username":"admin","password":"%s"}\n' "$URL" "$PASSWORD" > "$HERE/../.site.json"
echo "WordPress ready at $URL ($WP_PATH)"
