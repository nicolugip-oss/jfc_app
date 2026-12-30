// Die Challenges, die im Camp sicher dabei sind.
// In der echten App werden sie beim allerersten Start als Entwürfe angelegt (inkl. Titelbild aus server/presets/),
// damit der Admin sie im richtigen Moment freischalten und per Push ankündigen kann.
// Im Demo werden sie direkt veröffentlicht. Texte, Punkte und Deadline kann der Admin jederzeit anpassen.
// kind: 'task' = Task für Bonuspunkte (läuft das ganze Camp, eigener Abschnitt unter Challenges)
// groupPhoto: true = das hochgeladene Foto wird das Profilbild der Smallgroup
// vote: true = Smallgroups bewerten gegenseitig ihre Videos (1–10), Punkte 30/20/15/5 (VOTE_PRIZES in server/routes.js)
// questions: Antwortfelder [{ q: Frage, a: Lösung }] – Lösungen sieht nur der Admin (Teilnehmende erst nach der Deadline)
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
  {
    slug: 'black-stories-quiz',
    variant: 3, // Titelbild-Variante (public/cover.js)
    title: 'Black Stories, Bible Edition',
    points: 60,
    description: `Drei Geschichten aus der Bibel – jede endet tödlich. Aber was ist genau passiert, und um wen geht es?

• Eine Person liest die Geschichte vor. Euer Smallgroup-Leiter kennt die Lösung und beantwortet nur Fragen mit Ja oder Nein.
• Habt ihr's? Schreibt die Lösung unten ins Antwortfeld: wer es war und was passiert ist. Mit Bibelstelle ist's perfekt.
• Jede richtige Lösung gibt 20 Punkte.`,
    questions: [
      { q: 'Eine tödliche Hilfeleistung\nEin Mann möchte verhindern, dass ein wertvoller Gegenstand zu Boden fällt. Gerade deshalb verliert er sein Leben.',
        a: 'Usa will die Bundeslade auffangen (2. Samuel 6,3-7)' },
      { q: 'Die letzte Party\nEin König veranstaltet ein grosses Fest. Plötzlich erscheint eine mysteriöse Botschaft an der Wand. Noch in derselben Nacht ist der König tot.',
        a: 'König Belsazar (Daniel 5)' },
      { q: 'Der letzte Blick\nEine Familie flieht vor einer Katastrophe. Obwohl alle dieselbe Warnung erhalten haben, überlebt eine Person die Flucht nicht. Ein einziger Blick verändert alles.',
        a: 'Lots Frau (Genesis 19,15-26)' },
    ],
  },
  {
    slug: 'wer-bin-ich-quiz',
    variant: 0, // Titelbild-Variante (public/cover.js)
    title: 'Wer bin ich?',
    points: 50,
    description: `Fünf Personen aus der Bibel stellen sich vor – nur ihren Namen verraten sie nicht. Wer sind sie?

• Rätselt zusammen als Smallgroup
• Schreibt den Namen jeweils ins Antwortfeld
• Jede richtige Antwort gibt 10 Punkte`,
    questions: [
      { q: 'Ich erhielt einen ägyptischen Namen. Ich liess einen silbernen Becher im Gepäck meines jüngsten Bruders verstecken. Durch meine Traumdeutungen rettete ich ein ganzes Land vor einer Hungersnot.',
        a: 'Josef / Joseph' },
      { q: 'Ich verschonte meinen Verfolger in einer Höhle. Mein bester Freund war der Sohn meines Feindes. Ich wurde vom Propheten Samuel zum König gesalbt.',
        a: 'David' },
      { q: 'Ich ärgerte mich über das Wachstum und Verdorren einer Pflanze. Ich war enttäuscht darüber, dass Gott einer Stadt gnädig war. Statt nach Ninive wollte ich nach Tarsis reisen.',
        a: 'Jona / Jonas' },
      { q: 'Mein ursprünglicher Name war Hadassa. Ich wurde von meinem Cousin grossgezogen. Ich verhinderte die Vernichtung meines Volkes durch einen königlichen Erlass.',
        a: 'Esther / Ester' },
      { q: 'Ich stellte an meiner Hochzeit ein Rätsel, das niemand lösen konnte. Ich besiegte tausend Männer mit einem Eselskiefer. Mein Tod kostete mehr Gegner das Leben als meine bisherigen Kämpfe.',
        a: 'Simson / Samson' },
    ],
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

  // ---------- Tasks für Bonuspunkte (das ganze Camp lang) ----------
  {
    slug: 'task-bibel-tiktok',
    kind: 'task',
    variant: 3,
    vote: true, // Smallgroups bewerten gegenseitig ihre Videos (1–10)
    title: 'Bibel-TikTok',
    points: 30,
    description: `Dreht ein lustiges TikTok über eine Geschichte aus der Bibel! 🎬 David gegen Goliath, Jona im Fisch, Noah und die Arche … ihr wählt.

• Ladet euer Video hier hoch (ein Video pro Smallgroup)
• Schaut hier die Videos der anderen Smallgroups an und gebt jedem 1 bis 10 Punkte
• Das eigene Video könnt ihr nicht bewerten

So gibt es Bonuspunkte:
🥇 Bestes Video: 30 Punkte
🥈 Zweitbestes Video: 20 Punkte
🥉 Drittbestes Video: 15 Punkte
👏 Alle anderen Videos: 5 Punkte

Es zählt der Durchschnitt aller Bewertungen.`,
  },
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
    slug: 'task-black-stories-bonus',
    kind: 'task',
    variant: 1,
    title: 'Black Stories – Bonusrunde',
    points: 30,
    description: `Noch nicht genug? Drei weitere Black Stories aus der Bibel – für Bonuspunkte, das ganze Camp lang.

• Gleiche Regeln: Euer Smallgroup-Leiter kennt die Lösung und antwortet nur mit Ja oder Nein
• Schreibt die Lösungen in die Antwortfelder
• Jede richtige Lösung gibt 10 Bonuspunkte`,
    questions: [
      { q: 'Die tödliche Spende\nEin Ehepaar spendet Geld an eine Glaubensgemeinschaft. Wenige Stunden später sind beide tot. Dabei war die Höhe der Spende völlig irrelevant.',
        a: 'Hananias und Saphira (Apostelgeschichte 5,1-11)' },
      { q: 'Die langweilige Predigt\nWährend einer langen Rede stirbt ein junger Mann. Trotzdem wird die Versammlung fortgesetzt, und am Ende gehen alle getröstet nach Hause.',
        a: 'Paulus und Eutychus (Apostelgeschichte 20,7-12)' },
      { q: 'Vom Verbrecher zum Gott\nEin Mann sitzt nach einem Schiffsunglück an einem Feuer. Die Einheimischen halten ihn zunächst für einen Mörder. Kurze Zeit später glauben sie, dass er ein Gott sei.',
        a: 'Paulus auf Malta (Apostelgeschichte 28,1-6)' },
    ],
  },
  {
    slug: 'task-wer-bin-ich-bonus',
    kind: 'task',
    variant: 2,
    title: 'Wer bin ich? – Bonusrunde',
    points: 25,
    description: `Fünf weitere Personen aus der Bibel – für Bonuspunkte, das ganze Camp lang.

• Schreibt den Namen jeweils ins Antwortfeld
• Jede richtige Antwort gibt 5 Bonuspunkte`,
    questions: [
      { q: 'Mein ursprünglicher Name war Simon. Ich fand eine Münze im Maul eines Fisches. Ich hielt an Pfingsten eine Predigt, nach der sich rund 3000 Menschen taufen liessen.',
        a: 'Petrus' },
      { q: 'Ich war eine erfolgreiche Geschäftsfrau. Ich handelte mit Purpurstoffen. Paulus begegnete mir in Philippi.',
        a: 'Lydia' },
      { q: 'Mein Vater konnte vor meiner Geburt eine Zeit lang nicht sprechen. Jesus bezeichnete mich als mehr als einen Propheten. Ich wurde wegen meiner Kritik an Herodes ins Gefängnis geworfen.',
        a: 'Johannes der Täufer' },
      { q: 'Ich wurde von Gamaliel unterrichtet. Ich überlebte einen Schiffbruch vor Malta. Ich besass das römische Bürgerrecht und verkündete das Evangelium unter den Nichtjuden.',
        a: 'Paulus / Saulus' },
      { q: 'Ich war ein Pharisäer. Ich besuchte Jesus in der Nacht. Jesus erklärte mir, was es bedeutet, von Neuem geboren zu werden.',
        a: 'Nikodemus / Nicodemus' },
    ],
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
