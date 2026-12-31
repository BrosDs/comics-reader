# comics-reader — comic reader for the CBZ files on your own Google Drive

A static site that reads comics from the Google Drive of whoever signs in. On an iPhone, open it in Safari and add it to
the home screen. There is no server: the browser talks to Google directly, and the site contains no comics, titles,
covers or links to anybody's files. The folder can be anywhere the account has access to, shared folders included.
In a shared folder everybody keeps their own progress.

Every folder that holds CBZ files becomes a series. If the folder is used by the Splash desktop app, its cards, covers
and reading paths are shown instead, and what the owner has read there counts as read here. What the owner reads here
goes back to the desktop app, once allowed: the site leaves a `splash-telefono-<device>.json` file next to the data of
Splash. Phones and browsers read each other's files too, so they agree even when the PC is off. The profiles of the
desktop app can be chosen from the menu. `js/logic.js` holds the reading rules and `js/views.js` the continuous
scrolling and the thumbnails; `js/guide.js` draws the atlas of the publishing eras, the pages of characters and
authors and the recaps, whose texts come from the data of the desktop app. The same files are in the reader for Android. Volumes are read with byte ranges,
one page at a time, so a volume of some GB opens like a small one. Reading progress and the chosen folder are saved in
the private folder that Google Drive reserves to the app in each account, hence they follow the account from one
device to another. Lists and covers are kept in the browser, until "Esci" removes them.

Volumes can be downloaded to read them without network, and `sw.js` keeps the site itself, so it opens offline too.
Downloads run only while the site is open. The home page lists the files that arrived in the last two weeks, and a page
of statistics counts pages, volumes and time of reading; with the desktop app the numbers are the same it shows.

Prototype: CBZ only. A Google sign-in lasts an hour, then one tap renews it.

## Install

1. In the Google Cloud console enable the Google Drive API and create an OAuth client of type *Web application*. Its
   authorized redirect URI is the address of the site, with the final slash.
2. Write the client id in `js/config.js`. It is public by design; there is no client secret in this flow, never add one.
3. Publish the folder on any static host with HTTPS.

While the Google project is in testing mode, only the accounts listed as test users can sign in (100 at most).

## Usage

Sign in, open the comics folder and tap "Usa questa cartella". In the reader: tap the sides or swipe to turn, tap the
centre for the bars, double tap or pinch to zoom. The page button switches between single page, two pages and
continuous scrolling; the bars show the thumbnails of the pages. The bookmark button marks the page in view, with an
optional text; vote and state are set in the panel of a series, which also downloads the next volumes. "Scaricati" lists
and removes them. On an iPhone download from the site added to the home screen: Safari may delete the data of the sites
not opened for a week.

## Development

- `npm test` runs the unit tests; `CBZ=/a.cbz:/b.cbz npm test` also compares real volumes with Python's `zipfile`.
- `python3 tools/fake_google.py <folder>` serves the site with a fake Google, no account needed.
- `tools/webkit_flow.py` drives the whole site in WebKit, the engine of Safari, without opening windows.
  `tools/webkit_scroll.py` does the same for continuous scrolling and thumbnails,
  `tools/webkit_offline.py` for downloads, reading without network and statistics.
- A new file of the site must be listed in `sw.js`; a unit test checks it.
