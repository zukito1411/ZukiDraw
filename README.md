# ZukiDraw

ZukiDraw is an offline drawing studio and art library for Android phones and tablets. [Download the signed APK](https://github.com/zukito1411/ZukiDraw/releases/latest).

## Drawing

- Start from a square, portrait, landscape, phone, A4 or small preset, or enter a width and height from 16 to 4096 pixels.
- Preview 19 brush profiles in the brush library and save your own variants with size, opacity, smoothing, spacing and pen pressure. In Tool settings, adjust the distance over which the start and end of each stroke taper and set the tip width from 0% to 100%. Tool preferences save on the device.
- Tap **Edit color** to pick a hue, saturation and brightness, enter HEX or RGB, adjust alpha, mix two colors, and keep a palette.
- Use the paint bucket to fill connected areas or matching colors across the canvas. Choose how closely colors must match and sample the active layer or all visible layers. Draw mirrored strokes and filled or outlined shapes, or pick a color directly from the canvas.
- Pinch to zoom, drag with two fingers to pan, and twist with two fingers to rotate the view. Tap the zoom percentage to fit and straighten it. Use B for the last brush, C for colors, E for eraser, G for bucket fill, H for pan, I for the eyedropper, [ and ] to rotate, and 0 to reset. Undo and redo with Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z.
- Tap **Hide tools** or press F for a larger drawing area. Tap **Show tools**, press F or Escape, or use Android Back to bring back the toolbars. The translucent bars let the artwork show through when you pan or zoom.
- Tap **Grid** beside **Select** to toggle a drawing guide. The app remembers your choice on the device, and exports contain only the artwork.
- Add up to 12 layers. Name, duplicate, reorder, hide, lock or adjust their opacity. Merge two adjacent layers or all visible layers. Unlock layers before merging. Hidden layers stay separate when merging visible layers, and Undo restores the original layers during the editing session.
- Tap **Select** or press S, then draw a rectangle or freehand lasso on the active layer. Copy, cut, paste or clear pixels. Use **Transform** to drag the selection, resize with a corner or the scale slider, rotate or flip, then tap **Apply transform** to commit the edit.
- Tap **Add reference** to open a PNG, JPG or WebP. **Pin beside canvas** adds a movable reference that stays with the project and appears only in the editor. **Import as layer** puts the image on the canvas for tracing and includes it in image exports while the layer is visible.
- Export PNG, WebP or JPG at the original size or make a 50% or 25% copy. PNG and WebP support transparent backgrounds. An editable .zukidraw file keeps the layers and strokes intact and can be imported on another device.

## Library

Drawings save to this device as you work. Use the artwork menu to move a draft to a collection, rename it or make a copy. On desktop you can also drag an artwork card onto a collection. Choose Art gallery, Manga, Comics, Old book or Museum to change how the collection is displayed.

Artwork is stored in the app's local storage. Export editable project files before uninstalling or moving devices.

## Development

The same bundled editor runs in Android WebView and a modern browser. Use an up-to-date Android System WebView. The Android app has no internet permission. It uses the system file picker to open and save projects and images.

Run `npm test` and `npm run check`. For a browser preview, run `npm start` and open `http://localhost:8000`. Browser installation and offline caching are available when served over HTTPS or localhost.

To build the unsigned APK locally, set ANDROID_HOME to an SDK with Android 35 and build tools 36.0.0, install JDK 21, then run `bash scripts/build-android.sh`.

## Releases

Every push to `main` runs the checks and generates a signed release APK. The build uses the GitHub Actions run number for Android versionCode and the 1.0.x version.

The release workflow follows the other Zuki Android projects' permanent-key strategy. An initial release can use the four repository secrets ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS and ANDROID_KEY_PASSWORD. Without those secrets, the workflow generates a ZukiDraw key and retains it in a private draft signing backup. Keep any signing backup private and separate from published releases. Future releases reuse and verify the same certificate.

The workflow publishes the APK with its source commit and signing certificate SHA-256. After a successful publish it keeps the five newest ZukiDraw APK releases and prunes older published APK releases.
