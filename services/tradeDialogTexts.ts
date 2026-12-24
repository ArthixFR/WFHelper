/** The trade confirmation dialog as each client language prints it to EE.log.
 *  DE's public dictionaries do not carry these strings, so a language is added
 *  only once its text has been read from a real log. */

export interface TradeDialogTexts {
  locale: "en" | "fr";
  /** Opens the confirmation dialog. */
  confirm: string;
  offering: string;
  /** Divider before the received items; group 1 is the partner. */
  receiving: RegExp;
  success: string;
  /** Item wordings DE composes around a name, turned back into English. Absent
   *  for English itself. */
  names?: {
    /** Group 1 is the item the blueprint builds. */
    blueprint: RegExp;
    /** Group 1 is the era, group 2 the relic's code. */
    relic: RegExp;
    relicEras: Readonly<Record<string, string>>;
  };
}

export const TRADE_DIALOG_TEXTS: readonly TradeDialogTexts[] = [
  {
    locale: "en",
    confirm: "Are you sure you want to accept this trade?",
    offering: "You are offering:",
    receiving: /and will receive from\s+(.+?)\s+the following:/i,
    success: "The trade was successful!",
  },
  {
    locale: "fr",
    confirm: "Souhaitez-vous vraiment accepter cet échange?",
    offering: "Vous proposez:",
    receiving: /et vous recevrez de\s+(.+?)\s+ceci:/i,
    success: "L'échange a réussi!",
    names: {
      blueprint: /^(.+?)\s*\(Schéma\)$/i,
      relic: /^Relique\s+(\S+)\s+([A-Z]+\d*)$/i,
      relicEras: { "avant-garde": "Vanguard" },
    },
  },
];
