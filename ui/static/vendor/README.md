# Vendored PixiJS

Drop `pixi.min.js` (PixiJS v7.x, e.g. https://cdn.jsdelivr.net/npm/pixi.js@7.4.2/dist/pixi.min.js) in this
directory to make the node map work offline. It is embedded into the binary with the rest of `static/`.

Without it the UI tries the jsDelivr CDN, and if that fails too the map falls back to the plain SVG renderer.
