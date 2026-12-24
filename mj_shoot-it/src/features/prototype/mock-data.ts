import type { GalleryMeta, PhotoRow } from "./types";

export const gallery: GalleryMeta = {
  studio: "MJ Studio",
  client: "Amina & Yusuf",
  session: "Rooftop, golden hour",
  date: "14 December 2026",
  packageName: "The Rooftop Session",
  packageMaxPhotos: 4,
};

function frame(
  number: number,
  title: string,
  alt: string,
  selected = false,
): PhotoRow {
  const padded = String(number).padStart(2, "0");
  return {
    id: `p${padded}`,
    frame: `${padded}A`,
    title,
    src: `/prototype/frame-${padded}.jpg`,
    alt,
    selected,
    archived: false,
    reviewStatus: "pending",
    statusNote: "",
    replacement: null,
    revisionNote: "",
  };
}

export const initialPhotos: PhotoRow[] = [
  frame(
    1,
    "Both of us, laughing",
    "Amina and Yusuf laughing together on a sunlit rooftop, the city shimmering behind them",
    true,
  ),
  frame(
    2,
    "Wind in her hair",
    "Close portrait of Amina with the evening light catching her hair",
  ),
  frame(
    3,
    "Easy smile",
    "Yusuf smiling softly in warm side-lit golden hour light",
  ),
  frame(
    4,
    "The ring, the rail",
    "Close-up of the couple's hands on the rooftop railing, engagement ring catching the sun",
    true,
  ),
  frame(
    5,
    "Walking the edge",
    "Amina and Yusuf walking hand in hand along the rooftop edge at sunset",
  ),
  frame(
    6,
    "Silk in the light",
    "Ivory silk dress drifting in the breeze against a dark rooftop wall",
  ),
  frame(
    7,
    "Caught mid-laugh",
    "Yusuf leaning on the railing, laughing with his head tilted back",
  ),
  frame(
    8,
    "Forehead to forehead",
    "Amina and Yusuf silhouetted against the amber sky, foreheads touching",
    true,
  ),
  frame(
    9,
    "Quiet between us",
    "Tight close-up of the couple's foreheads touching in golden light",
  ),
  frame(
    10,
    "Rooftop lights",
    "Wide view of the rooftop terrace at dusk with string lights glowing over the city hills",
  ),
  frame(
    11,
    "Over the shoulder",
    "Amina glancing back over her shoulder in a portrait at sunset",
  ),
  frame(
    12,
    "A slow turn",
    "The couple dancing on the rooftop, slight motion blur in the dress",
  ),
];
