import type { Lang } from "../types";

type FieldGuide = Record<"purpose" | "tip" | "example", Record<Lang, string>>;

export const questionFieldGuide = {
  title: {
    purpose: {
      de: "Die Leitfrage steht in der Fragenübersicht. Sie gibt vor, auf welche Entwicklung der Scanner neue Meldungen prüft.",
      en: "The question appears in the overview and defines which development the scanner looks for in new signals.",
    },
    tip: {
      de: "Formuliere eine einzelne, offene Frage. Benenne die Entwicklung und grenze bei Bedarf den Ort oder Zeitraum ein.",
      en: "Ask one open question. Name the development and specify a place or time period if it helps narrow the scope.",
    },
    example: {
      de: "Wird aus dem Lotsenprojekt im Landkreis Miesbach ein dauerhaft finanziertes Angebot?",
      en: "Will the navigator pilot in Landkreis Miesbach become a permanently funded service?",
    },
  },
  driver: {
    purpose: {
      de: "Der Treiber steht unter der Frage. Er gibt dem Scanner Kontext dazu, welche Veränderung hinter der Frage steckt.",
      en: "The driver appears beneath the question and explains the underlying change the scanner should pay attention to.",
    },
    tip: {
      de: "Beschreibe in ein bis zwei Sätzen, was sich verändert und warum das für die Frage wichtig ist.",
      en: "In one or two sentences, describe what is changing and why it matters to this question.",
    },
    example: {
      de: "Die Projektförderung ist befristet. Die Anschlussfinanzierung entscheidet, ob das Angebot dauerhaft bestehen kann.",
      en: "The grant is time-limited. Follow-on funding will determine whether the service can continue permanently.",
    },
  },
  for_label: {
    purpose: {
      de: "Das Kurzlabel bezeichnet diese Richtung in der Fragenübersicht und bei den Belegen.",
      en: "The short label names this direction in the question overview and evidence views.",
    },
    tip: {
      de: "Fasse in wenigen Wörtern zusammen, was Belege auf dieser Seite anzeigen. Das Label sollte auch ohne den Fragetext verständlich sein.",
      en: "Use a few words to name the development this evidence points to. Make the label understandable on its own.",
    },
    example: { de: "Dauerhafte Finanzierung", en: "Permanent funding" },
  },
  for: {
    purpose: {
      de: "Der Scanner nutzt diese Kriterien, um Meldungen als Belege für die beobachtete Entwicklung einzuordnen.",
      en: "The scanner uses these criteria to identify signals that support the development being monitored.",
    },
    tip: {
      de: "Nenne beobachtbare Entscheidungen, Maßnahmen oder Ergebnisse. Wenn eine bloße Ankündigung noch kein Beleg ist, sag das ausdrücklich.",
      en: "Name observable decisions, actions or outcomes. State explicitly if an announcement alone is insufficient.",
    },
    example: {
      de: "Ein verabschiedeter Haushalt enthält einen dauerhaften Ansatz für das Lotsenangebot.",
      en: "An adopted budget includes a permanent line item for the navigator service.",
    },
  },
  against_label: {
    purpose: {
      de: "Das Kurzlabel benennt in Übersicht und Belegen, welche Entwicklung gegen die Leitfrage spricht oder auf Stabilität hinweist.",
      en: "The short label names evidence against the development, or evidence of stability, in the overview and evidence views.",
    },
    tip: {
      de: "Benenne die konkrete Gegenrichtung. Wähle eine ähnlich kurze Formulierung wie beim Kurzlabel dafür.",
      en: "Name the specific countertrend. Keep the wording about as short as the label for the other direction.",
    },
    example: { de: "Weiterhin befristet", en: "Still time-limited" },
  },
  against: {
    purpose: {
      de: "Diese Kriterien zeigen dem Scanner, welche Meldungen die beobachtete Entwicklung infrage stellen oder auf Stabilität hinweisen.",
      en: "These criteria tell the scanner what would challenge the monitored development or indicate stability.",
    },
    tip: {
      de: "Beschreibe konkrete Gegenbelege. Dass es zu einem Thema gerade keine Meldungen gibt, ist für sich genommen kein Gegenbeleg.",
      en: "Specify concrete counter-evidence. A lack of recent coverage is insufficient on its own.",
    },
    example: {
      de: "Ein Beschluss verlängert das Projekt befristet und lässt die Finanzierung danach ausdrücklich offen.",
      en: "A decision extends the pilot temporarily and explicitly leaves later funding unresolved.",
    },
  },
  sources: {
    purpose: {
      de: "Die Hinweise erscheinen auf der Fragendetailseite und helfen bei der Recherche. Welche Quellen der Scanner automatisch abruft, wird im Quellenkatalog festgelegt.",
      en: "These notes guide research from the question detail page. The source catalogue controls which sources the scanner collects automatically.",
    },
    tip: {
      de: "Nenne konkrete Dokumenttypen, zuständige Stellen oder Fundorte, an denen die erwarteten Belege sichtbar würden.",
      en: "Name specific document types, responsible bodies or places where the expected evidence would appear.",
    },
    example: {
      de: "Haushaltsplan und öffentliche Beschlussprotokolle des Kreistags.",
      en: "County budget and publicly available council minutes.",
    },
  },
} as const satisfies Record<string, FieldGuide>;
