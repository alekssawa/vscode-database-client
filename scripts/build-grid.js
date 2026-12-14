// Builds the React + AG Grid result view (webview/grid) into out/webview/grid.html.
// Used from webpack.config.js (so `npm run dev` / `npm run build` / F5 build it too),
// or directly: `node scripts/build-grid.js [--watch]`.
const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "out", "webview");

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="grid/main.css">
</head>
<body>
<div id="root"></div>
<script src="grid/main.js"></script>
</body>
</html>
`;

function options(isProd) {
    return {
        entryPoints: { main: path.join(root, "webview", "grid", "src", "main.tsx") },
        outdir: path.join(outDir, "grid"),
        bundle: true,
        format: "iife",
        platform: "browser",
        target: ["chrome108"],
        jsx: "automatic",
        minify: isProd,
        sourcemap: isProd ? false : "linked",
        loader: { ".ttf": "file", ".woff": "file", ".woff2": "file" },
        define: { "process.env.NODE_ENV": JSON.stringify(isProd ? "production" : "development") },
        logLevel: "info",
        plugins: [{
            name: "write-html",
            setup(build) {
                build.onEnd(() => {
                    fs.mkdirSync(outDir, { recursive: true });
                    fs.writeFileSync(path.join(outDir, "grid.html"), html);
                });
            },
        }],
    };
}

async function buildOnce(isProd) {
    await esbuild.build(options(isProd));
}

let watchContext;
async function watch() {
    if (watchContext) return;
    watchContext = await esbuild.context(options(false));
    await watchContext.watch();
}

module.exports = { buildOnce, watch };

if (require.main === module) {
    const run = process.argv.includes("--watch") ? watch() : buildOnce(process.argv.includes("--prod"));
    run.catch(() => process.exit(1));
}
