export interface Question {
  id: string;
  text: string;
  /** Kortare fråga för Bli kund-popupen och mobilappen, där alla tre står på samma skärm. */
  kort: string;
  /** Answering with this value disqualifies the visitor. */
  disqualifyOn: boolean;
  reason: string;
  help: string;
  /** Punktlista under hjälptexten, för en fråga som samlar flera fall. */
  items?: string[];
}

// Tre frågor, inte sex. Anställda, skog/lantbruk, taxi och utlandsmoms gäller
// sällan och sållade nästan aldrig bort någon som egna frågor — men varje fråga
// var ett steg till där besökaren kunde ge upp. De står nu som en lista i en
// enda fråga. Gamla svar i contact_requests har de gamla id:na kvar.
export const questions: Question[] = [
  { id: 'enskild', text: 'Driver du en enskild firma?', kort: 'Driver du en enskild firma?', disqualifyOn: false, reason: 'Enkla Bokslut är byggt specifikt för enskilda firmor.', help: 'Aktiebolag, handelsbolag och andra företagsformer har andra regler och omfattas därför inte av tjänsten.' },
  { id: 'omsattning', text: 'Har din verksamhet en årsomsättning på högst 3 miljoner kronor?', kort: 'Omsätter du högst 3 miljoner kr per år?', disqualifyOn: false, reason: 'Vi riktar oss till enskilda firmor med en årsomsättning på högst 3 miljoner kronor.', help: 'Enkla Bokslut bygger på de förenklade regler som gäller för verksamheter med en årsomsättning på högst 3 miljoner kronor.' },
  {
    id: 'undantag',
    text: 'Stämmer något av det här på din firma?',
    kort: 'Har du anställda, driver du skogsbruk, lantbruk eller persontransport, eller redovisar du moms i andra länder?',
    disqualifyOn: true,
    reason: 'Tyvärr kan vi inte hjälpa firmor med anställda, skogs- eller lantbruk, taxi eller moms i andra länder. De har särskilda regler som inte ingår i tjänsten.',
    help: 'Svara ja om minst en av de här stämmer:',
    items: [
      'Du har anställd personal (underleverantörer räknas inte)',
      'Du driver skogs- eller lantbruk',
      'Du kör taxi eller annan persontransport',
      'Du redovisar moms i något annat land än Sverige',
    ],
  },
];
