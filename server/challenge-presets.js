// Die Challenges, die im Camp sicher dabei sind.
// In der echten App werden sie beim allerersten Start als Entwürfe angelegt (inkl. Titelbild aus server/presets/),
// damit der Admin sie im richtigen Moment freischalten und per Push ankündigen kann.
// Im Demo werden sie direkt veröffentlicht. Texte, Punkte und Deadline kann der Admin jederzeit anpassen.
// kind: 'task' = Task für Bonuspunkte (läuft das ganze Camp, eigener Abschnitt unter Challenges)
// groupPhoto: true = das hochgeladene Foto wird das Profilbild der Smallgroup
// Neue Einträge kommen auch auf bestehenden Servern dazu (als Entwurf, siehe server/seed.js).
export const CHALLENGE_PRESETS = [
  {
    slug: 'start-jfc-gruppenbild',
    variant: 3, // Titelbild-Variante (public/cover.js)
    title: 'Start-Challenge: Euer JFC-Gruppenbild',
    points: 50,
    groupPhoto: true,
    description: `Zum Start ins Camp: Macht ein kreatives Gruppenbild eurer Smallgroup. Darauf müssen die Worte «Jesus First Camp 2026» oder einfach «JFC» vorkommen – geschrieben, gelegt, mit Händen geformt, aus Schuhen gebaut … je kreativer, desto besser.

• Die ganze Smallgroup ist auf dem Bild
• «Jesus First Camp 2026» oder «JFC» ist gut zu erkennen
• Euer Foto wird das Profilbild eurer Smallgroup in der App – auf der Startseite, in der Rangliste und auf dem Beamer`,
  },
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

  // ---------- Tasks für Bonuspunkte (das ganze Camp lang) ----------
  {
    slug: 'task-worship-flashmob',
    kind: 'task',
    variant: 2,
    title: 'Worship-Flashmob',
    points: 100,
    description: `Bringt über 30 Leute dazu, mit euch zusammen einen Worship-Song zu singen – im Foyer, beim Znacht, in der Pause …

• Über 30 Personen singen mit (eure Smallgroup zählt dazu)
• Filmt es als Beweis und ladet das Video hier hoch
• Bitte nicht während Celebration oder Input 😉`,
  },
  {
    slug: 'task-smallgroup-mix',
    kind: 'task',
    variant: 0,
    title: 'Neue Gesichter',
    points: 30,
    description: `Macht ein Foto mit einer anderen Smallgroup, die ihr vor dem Camp noch nicht gekannt habt.

• Beide Smallgroups ganz auf dem Bild
• Schreibt in den Kommentar, wie die andere Smallgroup heisst`,
  },
  {
    slug: 'task-helfende-haende',
    kind: 'task',
    variant: 1,
    title: 'Helfende Hände',
    points: 40,
    description: `Fragt das Camp-Team, wo ihr anpacken könnt – beim Aufräumen nach dem Znacht, beim Stühle stellen, beim Abbauen …

• Foto von euch beim Helfen
• Schreibt in den Kommentar, wem ihr geholfen habt`,
  },
  {
    slug: 'task-countdown-2027',
    kind: 'task',
    variant: 3,
    title: 'Countdown ins 2027',
    points: 30,
    description: `Filmt euren Smallgroup-Countdown in der Silvesternacht – von 10 bis zum «Happy New Year!» 🎆

• Die ganze Smallgroup ist im Video
• Ladet das Video bis am 1. Januar hoch`,
  },
];
