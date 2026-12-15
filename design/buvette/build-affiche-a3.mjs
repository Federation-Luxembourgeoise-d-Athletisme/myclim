// Affiche A3 de la buvette : menu complet + QR code vers /menu.
// Le contenu vient de src/site/bar-menu-config.js : après un changement de prix
// ou d'allergènes dans ce fichier, relancer le script suffit.
//
//   node design/buvette/build-affiche-a3.mjs <dossier « ppt » des cartes A0 décompressées> <dossier de sortie>
//
// Les polices (League Spartan, Horizon, Garet) et le lion sont repris du
// PowerPoint « Carte Boisson Buvette corrigee.pptx » ; ils ne sont pas dans le dépôt.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PNG } from "pngjs";
import QRCode from "qrcode";
import { ALLERGENS, ASK_ALLERGENS, buildPublicMenu, normalizeBarMenu, parseAllergens } from "../../src/site/bar-menu-config.js";

const MENU_URL = "https://cmcm-luxembourg-indoor-meeting.lu/menu";
const [, , pptDir, outDir] = process.argv;
if (!pptDir || !outDir) {
  console.error("Usage : node design/buvette/build-affiche-a3.mjs <dossier ppt> <dossier de sortie>");
  process.exit(1);
}

// Police embarquée dans le pptx (EOT) → TTF.
function readFont(name) {
  const eot = fs.readFileSync(path.join(pptDir, "fonts", name));
  const size = eot.readUInt32LE(4);
  const flags = eot.readUInt32LE(12);
  if (flags & 0x4) throw new Error(`${name} : police compressée, non prise en charge`);
  const ttf = Buffer.from(eot.subarray(eot.length - size));
  if (flags & 0x10000000) for (let i = 0; i < ttf.length; i += 1) ttf[i] ^= 0x50;
  return `data:font/ttf;base64,${ttf.toString("base64")}`;
}

const image = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString("base64")}`;
// Logo complet réduit 4 fois, sans le fin contour gris qui l'entoure dans le fichier.
function readLogo() {
  const source = PNG.sync.read(fs.readFileSync("src/assets/cmcm-logo.png"));
  const scale = 4;
  const target = new PNG({ width: Math.floor(source.width / scale), height: Math.floor(source.height / scale) });
  for (let y = 0; y < target.height; y += 1) {
    for (let x = 0; x < target.width; x += 1) {
      const sum = [0, 0, 0];
      for (let k = 0; k < scale * scale; k += 1) {
        const i = ((y * scale + Math.floor(k / scale)) * source.width + x * scale + (k % scale)) * 4;
        const alpha = source.data[i + 3] / 255;
        for (let c = 0; c < 3; c += 1) sum[c] += (source.data[i + c] * alpha + 255 * (1 - alpha)) / (scale * scale);
      }
      const grey = Math.max(...sum) - Math.min(...sum) < 24;
      const rx = x / target.width;
      const ry = y / target.height;
      // Le texte noir est entre 38 % et 93 % de la largeur ; le gris ailleurs est le contour.
      const outline = grey && (rx < 0.38 || rx > 0.93 || ry < 0.035 || ry > 0.965);
      const o = (y * target.width + x) * 4;
      for (let c = 0; c < 3; c += 1) target.data[o + c] = outline ? 255 : Math.round(sum[c]);
      target.data[o + 3] = 255;
    }
  }
  return `data:image/png;base64,${PNG.sync.write(target).toString("base64")}`;
}

const lion = image(path.join(pptDir, "media/image1.png"), "image/png");
const logo = readLogo();
const qr = await QRCode.toString(MENU_URL, { type: "svg", errorCorrectionLevel: "Q", margin: 0 });

const groups = Object.fromEntries(buildPublicMenu(normalizeBarMenu()).map((group) => [group.key, group]));
const price = (value) => value.toFixed(2).replace(".", ",");
const usedAllergens = new Set();

function row(entry) {
  const codes = parseAllergens(entry.allergens);
  codes.forEach((code) => usedAllergens.add(code));
  const mark = codes.length ? codes.join(", ") : entry.allergens === ASK_ALLERGENS ? "*" : "";
  return `<li><span>${entry.name.en}${mark ? ` <i>${mark}</i>` : ""}${entry.local ? ` <i class="local">local</i>` : ""}</span><b>${price(entry.price)}</b></li>`;
}

const column = (key) =>
  groups[key].categories.map((category) => `<section><h3>${category.label.en}</h3><ul>${category.items.map(row).join("")}</ul></section>`).join("");

const food = column("food");
const drinks = column("drinks");
const legend = [...usedAllergens].sort((a, b) => a - b).map((code) => `<span><b>${code}</b> ${ALLERGENS[code].en}</span>`).join(" ");

function html(bleed) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>CMCM Luxembourg Indoor Meeting – Food & drinks</title><style>
@font-face{font-family:Spartan;src:url(${readFont("font15.fntdata")})}
@font-face{font-family:Horizon;src:url(${readFont("font16.fntdata")})}
@font-face{font-family:Garet;src:url(${readFont("font17.fntdata")})}
@page{size:${297 + 2 * bleed}mm ${420 + 2 * bleed}mm;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${297 + 2 * bleed}mm;height:${420 + 2 * bleed}mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{position:relative;overflow:hidden;background:#fff;color:#fff;font-family:Garet,sans-serif;font-synthesis:none}
.half{position:absolute;top:0;bottom:${bleed + 88}mm;width:50%}
.food{left:0;background:#e53742;padding-left:${bleed + 13}mm;padding-right:11mm}
.drinks{right:0;background:#0199ff;padding-right:${bleed + 13}mm;padding-left:11mm}
.half{padding-top:${bleed + 53}mm}
.band{position:absolute;left:0;right:0;top:${bleed + 14}mm;height:27mm;background:#fff}
.band h2{position:absolute;top:0;height:27mm;width:50%;padding-top:1.6mm;text-align:center;font:400 62pt/27mm Spartan;letter-spacing:.12em;text-indent:.12em}
.band h2:first-of-type{left:0;padding-right:${12 - bleed}mm;color:#e53742}
.band h2:last-of-type{right:0;padding-left:${12 - bleed}mm;color:#0199ff}
.band img{position:absolute;left:50%;top:50%;width:40mm;transform:translate(-50%,-50%)}
.half{display:flex;flex-direction:column;justify-content:space-between;padding-bottom:12mm}
h3{font:400 18pt/1.2 Horizon;text-transform:uppercase;letter-spacing:.03em;margin-bottom:2mm}
ul{list-style:none}
li{display:flex;justify-content:space-between;align-items:baseline;gap:4mm;font-size:15.5pt;line-height:1.5;text-transform:uppercase;letter-spacing:.005em}
li b{font-weight:400;white-space:nowrap}
li i{font-style:normal;font-size:11pt;letter-spacing:0;white-space:nowrap}
.local{margin-left:.5mm;text-transform:none;opacity:.85}
.foot{position:absolute;left:${bleed + 13}mm;right:${bleed + 13}mm;bottom:${bleed + 12}mm;height:64mm;display:flex;gap:11mm;color:#111827}
.qr{flex:none;width:64mm;height:64mm}.qr svg{display:block;width:100%;height:100%}
.text{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:space-between}
.scan{font:400 32pt/1.05 Spartan;color:#e53742}
.scan small{display:block;margin-top:1.5mm;font:400 14pt/1.35 Garet;color:#111827}
.all{border-top:.5mm solid #fff;padding-top:5mm;font-size:11.5pt;line-height:1.5}
.all h3{font-size:13pt}
.all p+p{margin-top:1.5mm}
.all span{white-space:nowrap;margin-right:2.5mm}
.all b{font-weight:400}
.euro{font-size:11pt}
.logo{flex:none;width:60mm;align-self:flex-end}
</style>
<div class="half food">${food}<section class="all"><h3>Allergens</h3><p>${legend}</p><p>* Please ask at the bar.<br>All our food may contain traces of allergens.</p></section></div><div class="half drinks">${drinks}</div>
<div class="band"><h2>SNACKS</h2><h2>DRINKS</h2><img src="${lion}" alt=""></div>
<div class="foot"><div class="qr">${qr}</div><div class="text">
<p class="scan">Menu on your phone<small>Scan for prices, allergens and what is sold out.<br>Scannez pour voir les prix, les allergènes et les articles épuisés.</small></p>
<p class="euro">All prices in euros. Tous les prix sont en euros.</p>
</div><img class="logo" src="${logo}" alt="CMCM Luxembourg Indoor Meeting"></div></html>`;
}

fs.mkdirSync(outDir, { recursive: true });
for (const [name, bleed] of [["a3", 0], ["a3-fond-perdu", 5]]) {
  const file = path.resolve(outDir, `${name}.html`);
  fs.writeFileSync(file, html(bleed));
  console.log(pathToFileURL(file).href);
}
