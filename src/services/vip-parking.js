// Bloc « Parking » des e-mails VIP (Margot, 09/12/2026). Infos vérifiées le
// 09/12/2026 sur vdl.lu / visitluxembourg.com / coque.lu :
//   Coque : 2 rue Léon Hengen, L-1745, arrêt de tram « Coque » ;
//   P+R Bouillon : rue de Bouillon, L-1248 (Hollerich), gratuit, desservi par
//     des bus (pas de tram) → bus jusqu'à la Gare puis tram T1 ;
//   Parking du Glacis : allée Scheffer, L-2520 (Limpertsberg), payant du
//     lundi au vendredi de 8h à 18h seulement (info-lux, 09/2026) → gratuit le dimanche,
//     arrêt de tram T1 « Faïencerie » ;
//   Parking Erasme : rue Érasme, L-1468 (Kirchberg), payant, < 500 m à pied.
// Les transports publics sont gratuits au Luxembourg.

const PARKING_COPY = {
  fr: {
    title: "Parking",
    intro:
      "Le parking de la Coque est payant et très vite complet. Nous vous conseillons de vous garer sur l'un des parkings suivants et de prendre le tram (gratuit, comme tous les transports publics au Luxembourg) jusqu'à l'arrêt « Coque » :",
    items: [
      ["P+R Bouillon (gratuit)", "rue de Bouillon, L-1248 Luxembourg (Hollerich)", "bus jusqu'à la Gare centrale, puis tram T1 jusqu'à « Coque »"],
      ["Parking du Glacis (gratuit le dimanche)", "allée Scheffer, L-2520 Luxembourg (Limpertsberg)", "tram T1 à l'arrêt « Faïencerie » jusqu'à « Coque »"],
      ["Parking Erasme (payant)", "rue Érasme, L-1468 Luxembourg (Kirchberg)", "à moins de 500 m de la Coque, à pied"],
    ],
  },
  en: {
    title: "Parking",
    intro:
      "The Coque car park is paying and fills up very quickly. We recommend parking at one of the following car parks and taking the tram (free, like all public transport in Luxembourg) to the \"Coque\" stop:",
    items: [
      ["P+R Bouillon (free)", "rue de Bouillon, L-1248 Luxembourg (Hollerich)", "bus to the Central Station, then tram T1 to \"Coque\""],
      ["Glacis car park (free on Sundays)", "allée Scheffer, L-2520 Luxembourg (Limpertsberg)", "tram T1 from the \"Faïencerie\" stop to \"Coque\""],
      ["Erasme car park (paying)", "rue Érasme, L-1468 Luxembourg (Kirchberg)", "less than 500 m from the Coque, on foot"],
    ],
  },
  de: {
    title: "Parken",
    intro:
      "Der Parkplatz der Coque ist kostenpflichtig und schnell voll. Wir empfehlen Ihnen, auf einem der folgenden Parkplätze zu parken und die Tram (kostenlos, wie alle öffentlichen Verkehrsmittel in Luxemburg) bis zur Haltestelle „Coque“ zu nehmen:",
    items: [
      ["P+R Bouillon (kostenlos)", "rue de Bouillon, L-1248 Luxemburg (Hollerich)", "Bus bis zum Hauptbahnhof, dann Tram T1 bis „Coque“"],
      ["Parking Glacis (sonntags kostenlos)", "allée Scheffer, L-2520 Luxemburg (Limpertsberg)", "Tram T1 ab Haltestelle „Faïencerie“ bis „Coque“"],
      ["Parking Erasme (kostenpflichtig)", "rue Érasme, L-1468 Luxemburg (Kirchberg)", "weniger als 500 m von der Coque, zu Fuß"],
    ],
  },
};

function getCopy(language) {
  return PARKING_COPY[language] || PARKING_COPY.fr;
}

export function buildVipParkingText(language) {
  const copy = getCopy(language);
  return [`${copy.title} :`, copy.intro, ...copy.items.map(([name, address, how]) => `- ${name} – ${address} : ${how}`)].join("\n");
}

export function buildVipParkingHtml(language) {
  const copy = getCopy(language);
  const rows = copy.items
    .map(
      ([name, address, how]) => `
            <li style="margin:0 0 8px 0;"><strong>${name}</strong><br />
              <span style="color:#475569;">${address}</span><br />
              <span style="color:#0f5f9c;">${how}</span></li>`,
    )
    .join("");
  return `
        <div style="margin:0 0 18px 0;padding:14px 16px;border-radius:10px;background:#f4f7fb;border:1px solid #dfe7f1;">
          <p style="margin:0 0 8px 0;font-size:16px;font-weight:700;">🅿️ ${copy.title}</p>
          <p style="margin:0 0 10px 0;font-size:15px;line-height:1.6;">${copy.intro}</p>
          <ul style="margin:0;padding-left:18px;font-size:15px;line-height:1.5;">${rows}
          </ul>
        </div>`;
}
