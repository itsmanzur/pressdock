=== Pressdock Connector – Offline Data Sync ===
Contributors: itsmanzur
Tags: sync, rest-api, offline, desktop app, application passwords
Requires at least: 6.0
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Edit your WordPress plugin data offline in the Pressdock app, then sync it back safely with conflict detection and undo.

== Description ==

Pressdock Connector turns supported WordPress data into a sync-ready REST API. The Pressdock desktop app downloads your data, lets you work offline, and pushes your changes back safely.

**How it works**

* Plugins register "entities" (a post type, a custom table, a settings group) through an adapter.
* Every change, including edits made in the normal WordPress admin, is written to a change log. The app asks for everything that changed since its last cursor.
* Every record has a revision number. If a record changed on the server while you were offline, the push is not applied. You get a conflict with the current server version instead of silent data loss.
* Every batch is idempotent. A retried upload never applies twice.
* A snapshot is taken before each update or delete, so an administrator can undo a whole batch from Pressdock → Devices & activity.

**Built for safety**

* Authentication uses WordPress Application Passwords. The API refuses plain HTTP, except on local development hosts when you switch that on.
* Every request is checked against the normal WordPress capabilities of the signed-in user.
* Lost a laptop? Remove its access in one click, and have the app erase its local copy the next time it is opened online.
* Side effects such as notification emails can be muted while a sync runs (`Pressdock\Context::is_syncing()`).
* No external requests. No tracking. No ads. No locked features.

**Included**

* An adapter for core posts (title, content, status).
* Any other post type without code: switch it on under Pressdock → Data sources. Title, content, excerpt, status, slug, parent, order, featured image and taxonomies are included when the post type supports them, and you choose which custom fields to sync and how to edit them (text, number, yes/no, date, HTML). Fields holding serialized data are never offered, so they cannot be damaged.
* Adapters for Hejazer Kafela and Hejazer Kafela Pro. They load only while those plugins are active.
* Base classes for post-type entities and custom-table entities, so other plugins can add an adapter in a few lines.
* An admin dashboard (Pressdock menu) with connection health, data sources, connected devices and sync history with undo.

**Companion apps**

This plugin is the server side. You edit the data in a separate Pressdock client:

* Pressdock web app: https://app.thereadscope.com/ . Runs in any modern browser, can be installed like an app, and keeps working offline. Your data is stored in that browser.
* Pressdock desktop app for Windows, macOS and Linux (same app, with the password kept in the operating system keychain): https://github.com/itsmanzur/pressdock/releases/latest

The apps talk only to your own site, using the Application Password you create. No Pressdock server sits in between: the web app is static files, and the site address and username that the dashboard button passes to it travel in the URL fragment, which is never sent to the server that hosts it.

**For developers**

Register entities with the `pdock_register_entities` filter:

`add_filter( 'pdock_register_entities', function ( $adapters ) { $adapters[] = new My_Adapter(); return $adapters; } );`

An adapter implements `Pressdock\Contracts\EntityAdapter` or extends `Pressdock\Adapters\AbstractPostAdapter` / `Pressdock\Adapters\AbstractTableAdapter`. Call `Pressdock\Tracker::touch( $entity, $id, $action )` after your own writes. The adapter guide (`docs/adapter-guide.md`) and the full REST contract (`docs/api-contract.md`) are in the source repository: https://github.com/itsmanzur/pressdock

== Installation ==

1. Upload the plugin and activate it.
2. Go to Users → Profile and create an Application Password named "Pressdock".
3. Click "Open web app" on the Pressdock dashboard (or open https://app.thereadscope.com/), paste the Application Password and save.
4. Review which entities are shared under Pressdock → Data sources.

== Frequently Asked Questions ==

= Does it send my data anywhere? =

No. The plugin makes no outgoing requests. Only a client you authenticate with an Application Password can read or write data.

= Why does it say my site needs HTTPS? =

Application Passwords travel in an HTTP header, so the API refuses unencrypted connections. Plain HTTP is accepted only on a development site: when the WordPress environment type is "local", or when you enable "Allow HTTP on local development hosts" under Pressdock → Settings and the site runs on localhost, 127.0.0.1, *.local, *.localhost or *.test. WP_DEBUG does not relax this.

= What happens when two people edit the same record? =

The second push is not applied. The app receives a conflict that contains the current server version, so you can decide which one to keep.

= Can I undo a sync? =

Yes. Administrators can undo a whole batch from Pressdock → Devices & activity while its snapshots are kept (14 days by default).

= A device was lost or stolen. What can I do? =

Go to Pressdock → Devices & activity. "Remove access" deletes the device's Application Password at once, so it can no longer read or change anything. "Remove & erase" also makes the app delete its local data and saved password the next time it is opened with an internet connection. A device that stays offline cannot be erased remotely, and files exported from the app are not touched, so also use disk encryption and a screen lock on your devices.

= What is removed when I delete the plugin? =

Nothing, unless you first turn on "Delete data on uninstall" under Pressdock → Settings. Your plugin data itself is never removed.

== External services ==

The plugin itself makes no outgoing requests. One button links to an outside service:

* **Pressdock web app** (https://app.thereadscope.com/), a static web app hosted on GitHub Pages. The "Open web app" button on the Pressdock dashboard opens it in a new tab, only when you click it. The link carries your site address and WordPress username in the URL fragment (the part after `#`), which the browser never sends to the server, so the host receives only a normal page request (your IP address and browser details, as with any website). Your Application Password is never part of the link. After that, the app talks only to your own site. The link address can be changed with the `pdock_app_url` filter. Hosting: GitHub Pages, GitHub Privacy Statement https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement and Terms of Service https://docs.github.com/site-policy/github-terms/github-terms-of-service

== Screenshots ==

1. Dashboard: connect a device in three steps, connection health and recent syncs.
2. Data sources: choose which plugin data the apps can see, grouped by plugin.
3. Devices & activity: connected devices and sync history with one-click undo.
4. Settings: local HTTP for development sites, undo retention and uninstall behaviour.

== Changelog ==

= 1.0.0 =
* First release: adapter registry, change log, pull, push with conflict detection, idempotent batches, undo, removing and erasing lost devices, media upload, admin dashboard, posts adapter, any post type without code, gzip for large API responses, Bengali (bn_BD) translation.

== Upgrade Notice ==

= 1.0.0 =
First release.
