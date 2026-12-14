/** What each field of a monitoring question is for, how to write it, and an example. */
type FieldGuide = Record<"purpose" | "tip" | "example", string>;

export const questionFieldGuide = {
  title: {
    purpose: "Die Leitfrage steht in der Fragenübersicht. Sie gibt vor, auf welche Entwicklung der Scanner neue Meldungen prüft.",
    tip: "Formuliere eine einzelne, offene Frage. Benenne die Entwicklung und grenze bei Bedarf den Ort oder Zeitraum ein.",
    example: "Wird aus dem Lotsenprojekt im Landkreis Miesbach ein dauerhaft finanziertes Angebot?",
  },
  driver: {
    purpose: "Der Treiber steht unter der Frage. Er gibt dem Scanner Kontext dazu, welche Veränderung hinter der Frage steckt.",
    tip: "Beschreibe in ein bis zwei Sätzen, was sich verändert und warum das für die Frage wichtig ist.",
    example: "Die Projektförderung ist befristet. Die Anschlussfinanzierung entscheidet, ob das Angebot dauerhaft bestehen kann.",
  },
  for_label: {
    purpose: "Das Kurzlabel bezeichnet diese Richtung in der Fragenübersicht und bei den Belegen.",
    tip: "Fasse in wenigen Wörtern zusammen, was Belege auf dieser Seite anzeigen. Das Label sollte auch ohne den Fragetext verständlich sein.",
    example: "Dauerhafte Finanzierung",
  },
  for: {
    purpose: "Der Scanner nutzt diese Kriterien, um Meldungen als Belege für die beobachtete Entwicklung einzuordnen.",
    tip: "Nenne beobachtbare Entscheidungen, Maßnahmen oder Ergebnisse. Wenn eine bloße Ankündigung noch kein Beleg ist, sag das ausdrücklich.",
    example: "Ein verabschiedeter Haushalt enthält einen dauerhaften Ansatz für das Lotsenangebot.",
  },
  against_label: {
    purpose: "Das Kurzlabel benennt in Übersicht und Belegen, welche Entwicklung gegen die Leitfrage spricht oder auf Stabilität hinweist.",
    tip: "Benenne die konkrete Gegenrichtung. Wähle eine ähnlich kurze Formulierung wie beim Kurzlabel dafür.",
    example: "Weiterhin befristet",
  },
  against: {
    purpose: "Diese Kriterien zeigen dem Scanner, welche Meldungen die beobachtete Entwicklung infrage stellen oder auf Stabilität hinweisen.",
    tip: "Beschreibe konkrete Gegenbelege. Dass es zu einem Thema gerade keine Meldungen gibt, ist für sich genommen kein Gegenbeleg.",
    example: "Ein Beschluss verlängert das Projekt befristet und lässt die Finanzierung danach ausdrücklich offen.",
  },
  sources: {
    purpose: "Die Hinweise erscheinen auf der Fragendetailseite und helfen bei der Recherche. Welche Quellen der Scanner automatisch abruft, wird im Quellenkatalog festgelegt.",
    tip: "Nenne konkrete Dokumenttypen, zuständige Stellen oder Fundorte, an denen die erwarteten Belege sichtbar würden.",
    example: "Haushaltsplan und öffentliche Beschlussprotokolle des Kreistags.",
  },
} as const satisfies Record<string, FieldGuide>;
