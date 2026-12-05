<?php
/**
 * Bundled translations.
 *
 * @package Pressdock
 */

/**
 * The Bengali translation ships with the plugin and loads.
 */
class TranslationTest extends Pdock_Test_Case {

	/**
	 * Bengali for a site set to bn_BD.
	 */
	public function test_bengali_loads() {
		$bengali = static function () {
			return 'bn_BD';
		};
		add_filter( 'plugin_locale', $bengali );
		unload_textdomain( 'pressdock' );
		Pressdock\Plugin::load_translations();

		$this->assertSame( 'সিঙ্ক', __( 'Sync', 'pressdock' ) );
		$this->assertSame( '%dটি সংঘাত', _n( '%d conflict', '%d conflicts', 3, 'pressdock' ) );

		remove_filter( 'plugin_locale', $bengali );
		unload_textdomain( 'pressdock' );
		$this->assertSame( 'Sync', __( 'Sync', 'pressdock' ) );
	}

	/**
	 * Every string of the template has a Bengali translation (URLs and the author name excepted).
	 */
	public function test_bengali_is_complete() {
		$po = file_get_contents( dirname( __DIR__ ) . '/languages/pressdock-bn_BD.po' ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		$this->assertIsString( $po );
		preg_match_all( '/^msgid "(.+)"\n(?:msgid_plural "[^\n]*"\n)?msgstr(?:\[0\])? ""$/m', $po, $empty );
		$left = array_diff( $empty[1], array( 'https://thereadscope.com', 'https://github.com/itsmanzur/pressdock', 'thereadscope' ) );
		$this->assertSame( array(), array_values( $left ) );

		$pot = file_get_contents( dirname( __DIR__ ) . '/languages/pressdock.pot' ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		$this->assertSame( substr_count( $pot, "\nmsgid " ), substr_count( $po, "\nmsgid " ), 'The .po must be rebuilt from the current .pot.' );
	}
}
