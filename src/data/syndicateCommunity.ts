// Syndicates DE's export does not list yet, hand-entered from the community wiki.
// The generated table wins as soon as it carries the same tag, so an entry here
// is dropped once the package catches up.
import type { SyndicateMeta, SyndicateSacrificeItem } from "../../config/shared/syndicateTypes.js";

function item(itemType: string, count: number, name: string): SyndicateSacrificeItem {
  return { itemType, count, name };
}

/** Hand-entered rows must say what the game calls their credit cost: a new
 *  region can rename it (Fornax says Bits), and nothing generated catches that. */
type CommunitySyndicate = SyndicateMeta & Required<Pick<SyndicateMeta, "costCurrency">>;

const FORNAX = "/Lotus/Types/Gameplay/TauFornax/Resources/";

/** Source: https://wiki.warframe.com/w/Fornax_Alliance (revision 2829744, edited
 *  2026-12-11). Item ids are DE's live ExportResources entries for those names.
 *  The game and the wiki both label the credit cost "Bits", and the wiki links
 *  that label to its Credits page; DE's export calls Bits "currency on Fornax".
 *  Ranks 1-4 therefore ship it as `credits`, and `costCurrency` makes the
 *  planner show it the way the game does. Rank 5 carries no cost
 *  and is flagged `costUnknown` until the wiki or DE confirms it (the wiki marks
 *  those figures as placeholders). The daily pool field follows
 *  DE's DailyAffiliation<Name> pattern and is unconfirmed; an absent field reads
 *  as "not reported", never as a wrong number. */
const COMMUNITY_SYNDICATES: readonly CommunitySyndicate[] = [
  {
    tag: "TauFornaxSyndicate",
    name: "Fornax Alliance",
    wikiPage: "Fornax Alliance",
    kind: "openWorld",
    dailyBin: "TAUFORNAX",
    dailyField: "DailyAffiliationTauFornax",
    costCurrency: "bits",
    titles: [
      {
        level: 1,
        name: "Curiosity",
        minStanding: 5000,
        maxStanding: 22000,
        sacrifice: {
          credits: 10000,
          items: [
            item(`${FORNAX}TauFornaxDogTagJoker`, 1, "Fornax Alliance Joker Card"),
            item(`${FORNAX}TauFornaxResourceSentientVitalizer`, 300, "Sentient Vitalizer"),
            item(`${FORNAX}TauFornaxResourceChips`, 10000, "Chips"),
          ],
        },
      },
      {
        level: 2,
        name: "Feature",
        minStanding: 22000,
        maxStanding: 44000,
        sacrifice: {
          credits: 25000,
          items: [
            item(`${FORNAX}TauFornaxDogTagJack`, 2, "Fornax Alliance Jack Card"),
            item(`${FORNAX}TauFornaxResourceLastbloomSignet`, 40, "Lastbloom Signet"),
            item(`${FORNAX}TauFornaxResourceChips`, 20000, "Chips"),
          ],
        },
      },
      {
        level: 3,
        name: "Headliner",
        minStanding: 44000,
        maxStanding: 70000,
        sacrifice: {
          credits: 50000,
          items: [
            item(`${FORNAX}TauFornaxDogTagQueen`, 3, "Fornax Alliance Queen Card"),
            item(`${FORNAX}TauFornaxResourceHydraulysticFluid`, 60, "Hydraulystic Fluid"),
            item(`${FORNAX}TauFornaxResourceChips`, 30000, "Chips"),
          ],
        },
      },
      {
        level: 4,
        name: "Celebrity",
        minStanding: 70000,
        maxStanding: 99000,
        sacrifice: {
          credits: 100000,
          items: [
            item(`${FORNAX}TauFornaxDogTagKing`, 4, "Fornax Alliance King Card"),
            item(`${FORNAX}TauFornaxResourceUniversalAmniotika`, 80, "Universal Amniotika"),
            item(`${FORNAX}TauFornaxResourceChips`, 40000, "Chips"),
          ],
        },
      },
      {
        level: 5,
        name: "Blockbuster",
        minStanding: 99000,
        maxStanding: 132000,
        costUnknown: true,
      },
    ],
  },
];

/** The generated table plus every community entry whose tag it does not carry. */
export function withCommunitySyndicates(
  generated: readonly SyndicateMeta[],
  community: readonly SyndicateMeta[] = COMMUNITY_SYNDICATES,
): SyndicateMeta[] {
  const known = new Set(generated.map((meta) => meta.tag));
  return [...generated, ...community.filter((meta) => !known.has(meta.tag))];
}
