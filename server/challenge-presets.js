// Die Challenges, die im Camp sicher dabei sind.
// In der echten App werden sie beim allerersten Start als Entwürfe angelegt (inkl. Titelbild aus server/presets/),
// damit der Admin sie im richtigen Moment freischalten und per Push ankündigen kann.
// Im Demo werden sie direkt veröffentlicht. Texte, Punkte und Deadline kann der Admin jederzeit anpassen.
export const CHALLENGE_PRESETS = [
  {
    slug: 'camp-news',
    variant: 2, // Titelbild-Variante (public/cover.js)
    title: 'Camp News',
    points: 100,
    description: `Dreht eine lustige Nachrichtensendung über das, was bisher im Camp passiert ist. Moderation, Live-Schaltung, Wetterbericht, Interviews mit Leitern – alles ist erlaubt.

• Max. 2 Minuten
• Die ganze Smallgroup ist mindestens einmal im Bild
• Ladet das Video hier hoch (am besten in 1080p filmen, nicht in 4K)

Vielleicht läuft eure Sendung im Abendprogramm 👀`,
  },
  {
    slug: 'no-talent-talent-show',
    variant: 0, // Titelbild-Variante (public/cover.js)
    title: 'No Talent Talent Show',
    points: 100,
    description: `Präsentiert gemeinsam ein möglichst absurdes und unnötiges Talent – je sinnloser, desto besser.

Ideen: synchron gähnen, menschliches Tetris, mit einem Löffel auf der Nase ein Worship-Song singen …

• Die ganze Smallgroup macht mit
• Video (max. 1 Minute) oder Fotoserie hochladen`,
  },
  {
    slug: 'kreuzwortraetsel-des-tages',
    variant: 1, // Titelbild-Variante (public/cover.js)
    title: 'Kreuzworträtsel des Tages',
    points: 50,
    description: `Jeden Tag gibt es ein neues Kreuzworträtsel rund um Bibel, Camp und ICF. Ihr bekommt es von euren Leitern.

• Löst es als Smallgroup
• Ladet ein Foto vom ausgefüllten Rätsel hoch
• Schreibt das Lösungswort in den Kommentar`,
  },
  {
    slug: 'wer-bin-ich-raetsel',
    variant: 0, // Titelbild-Variante (public/cover.js)
    title: 'Wer bin ich-Rätsel',
    points: 50,
    description: `«Ich war Zöllner und ziemlich klein. Um Jesus zu sehen, bin ich auf einen Baum geklettert – danach war mein Leben komplett anders.»

Wer bin ich?

• Schreibt eure Antwort (mit Bibelstelle) in den Kommentar
• Stellt die Person als Smallgroup auf einem Foto nach`,
  },
  {
    slug: 'black-story-bible-edition',
    variant: 3, // Titelbild-Variante (public/cover.js)
    title: 'Black Story, Bible Edition',
    points: 50,
    description: `«Ein Mann verliert all seine Kraft – und zwar beim Coiffeur.»

Was ist passiert? Ihr dürft eurem Smallgroup-Leiter nur Fragen stellen, die man mit Ja oder Nein beantworten kann.

• Schreibt die Lösung (mit Bibelstelle) in den Kommentar
• Stellt die Szene auf einem Foto nach`,
  },
  {
    slug: 'rainbow-hunt',
    variant: 1, // Titelbild-Variante (public/cover.js)
    title: 'Rainbow Hunt',
    points: 70,
    description: `Findet sieben Gegenstände in den Farben des Regenbogens: Rot, Orange, Gelb, Grün, Blau, Indigo, Violett.

• Legt sie in der richtigen Reihenfolge nebeneinander
• Alle sieben auf einem Foto
• Nur Sachen aus dem Camp – nichts kaufen

Bonus: Die ganze Smallgroup ist mit auf dem Bild.`,
  },
];
