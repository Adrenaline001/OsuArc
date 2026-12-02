/* eslint @typescript-eslint/no-var-requires: "off"  */
// The asset-relocator-loader is only needed for the main process (native .node modules).
// In the renderer it injects a `__dirname` reference which crashes in the browser context.
const rules = require("./webpack.rules").filter((rule) => {
  const use = rule.use;
  return !(use && typeof use === "object" && use.loader && String(use.loader).includes("asset-relocator"));
});
const plugins = require("./webpack.renderer.plugins");
const TsconfigPathsPlugin = require("tsconfig-paths-webpack-plugin");
const path = require("path");

rules.push({
  test: /\.css$/,
  use: [
    { loader: "style-loader" },
    { loader: "css-loader", options: { importLoaders: 1 } },
    {
      loader: "postcss-loader",
      options: {
        postcssOptions: {
          config: path.join(__dirname, "postcss.config.js"),
        },
      },
    },
  ],
});

module.exports = {
  module: {
    rules,
  },
  plugins: plugins,
  resolve: {
    fallback: { domain: false },
    extensions: [".js", ".ts", ".jsx", ".tsx", ".css"],
    plugins: [
      new TsconfigPathsPlugin({
        baseUrl: ".",
      }),
    ],
  },
};
