import { makeBadge, defaultTitle } from "./widget.js";

let appCount = 1;
appCount = appCount + 2;
const badge = makeBadge(defaultTitle);
console.log(appCount, badge);
