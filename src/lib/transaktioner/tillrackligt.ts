/**
 * Bedömningen av om underlaget räcker för att bokföra transaktionen
 * (`transaktioner.tillrackligt`). Skrivs av Flöde (@/lib/kontering/omgang);
 * det som saknas tar frågemejlet upp med kunden (@/lib/transaktioner/fragemejl).
 */

export interface Saknad {
  /** Kort, det kunden ska svara på: "momsbeloppet", "köparens VAT-nummer". */
  vad: string;
  /** Varför det behövs, för den som läser. */
  varfor: string;
}

export interface Tillrackligt {
  status: 'tillrackligt' | 'saknar';
  saknas: Saknad[];
  /** Rimliga antaganden AI:n gjort i stället för att fråga. */
  antaganden: string;
  modell: string;
}
