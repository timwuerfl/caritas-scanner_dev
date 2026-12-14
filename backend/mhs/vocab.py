"""Controlled vocabularies (spec §2), transcribed from the source-architecture brief
(docs/brief/source-architecture.txt): the report's nine layers, its six signal
families and the topic codes grouped under them, the relation types of its evidence
graph and the authority tiers. The extractor, the judge and the UI may not invent a
code outside these tables."""
from __future__ import annotations

from typing import NamedTuple


class Label(NamedTuple):
    de: str


# --- layers (a source belongs to exactly one) ---------------------------------
LAYERS: dict[str, Label] = {
    "gemeinden": Label("Gemeinden"),
    "landkreis": Label("Landkreis & Dienste"),
    "wohlfahrt": Label("Wohlfahrt & Zivilgesellschaft"),
    "kirche": Label("Kirche"),
    "bezirk": Label("Bezirk Oberbayern"),
    "freistaat": Label("Freistaat Bayern"),
    "bund": Label("Bund"),
    "medien": Label("Medien & Forschung"),
    "vergleich": Label("Vergleichsfälle"),
}

# --- topics, grouped under the report's six signal families --------------------
FAMILIES: dict[str, Label] = {
    "struktur": Label("Struktur"),
    "personal": Label("Personal"),
    "bedarf": Label("Bedarf & Angebot"),
    "geld": Label("Geld"),
    "regeln": Label("Regeln"),
    "stimmung": Label("Stimmung"),
}

_TOPICS_BY_FAMILY: dict[str, dict[str, Label]] = {
    "struktur": {
        "koordination": Label("Koordination & Netzwerke"),
        "steuerung": Label("Steuerung, Mandat & Trägerschaft"),
        "verstetigung": Label("Verstetigung & Regelfinanzierung"),
        "interkommunal": Label("Interkommunale Zusammenarbeit"),
        "quartier": Label("Quartier & Sozialraum"),
        "daten": Label("Daten & Sozialberichterstattung"),
        "kirchenstruktur": Label("Kirchliche Strukturen"),
        "traegerwandel": Label("Trägerwandel (Fusion, Schließung, Neugründung)"),
    },
    "personal": {
        "fachkraefte": Label("Fachkräfte"),
        "stellen": Label("Stellen & Nachbesetzung"),
        "leitung": Label("Leitungswechsel & Ämter"),
        "ehrenamt": Label("Ehrenamt"),
    },
    "bedarf": {
        "pflege": Label("Pflege & Alter"),
        "jugend-familie": Label("Jugend, Familie & Kita"),
        "eingliederung": Label("Eingliederung & Inklusion"),
        "psyche": Label("Psychische Gesundheit & Sucht"),
        "armut": Label("Armut & Grundsicherung"),
        "wohnen": Label("Wohnen & Wohnungsnot"),
        "integration": Label("Migration & Integration"),
        "teilhabe": Label("Einsamkeit & Teilhabe"),
        "gesundheit": Label("Gesundheitsversorgung"),
        "mobilitaet": Label("Mobilität & Erreichbarkeit"),
        "demografie": Label("Demografie"),
    },
    "geld": {
        "haushalt": Label("Kommunalhaushalt"),
        "umlagen": Label("Kreis- & Bezirksumlage"),
        "foerderung": Label("Förderung & Zuschüsse"),
        "foerderende": Label("Förderende & Anschlussfinanzierung"),
        "vereinbarungen": Label("Leistungs- & Vergütungsvereinbarungen"),
    },
    "regeln": {
        "gesetzgebung": Label("Gesetzgebung & Verordnung"),
        "sgb": Label("SGB-Reformen"),
        "landesprogramm": Label("Landesprogramme"),
    },
    "stimmung": {
        "politik": Label("Politischer Wechsel"),
        "kontroverse": Label("Kontroverse & Protest"),
    },
}

TOPICS: dict[str, Label] = {code: lbl for topics in _TOPICS_BY_FAMILY.values() for code, lbl in topics.items()}
TOPIC_FAMILY: dict[str, str] = {code: fam for fam, topics in _TOPICS_BY_FAMILY.items() for code in topics}

# --- signal types (the form of the development; one per signal) ---------------
SIGNAL_TYPE_LABELS: dict[str, Label] = {
    "decision": Label("Beschluss"),
    "announcement": Label("Ankündigung"),
    "budget": Label("Haushalt"),
    "funding_call": Label("Förderaufruf"),
    # openings, closures, Aufnahmestopp, reduced hours
    "service_change": Label("Angebotsänderung"),
    # vacancies, leadership changes, recruitment failures
    "staffing": Label("Personal"),
    "planning": Label("Planung"),
    "disruption": Label("Störung"),
    "research": Label("Forschung"),
    "event": Label("Veranstaltung"),
    "position": Label("Positionierung"),
    "data_release": Label("Datenveröffentlichung"),
}
SIGNAL_TYPES: list[str] = list(SIGNAL_TYPE_LABELS)

# --- sources ------------------------------------------------------------------
AUTHORITY_WEIGHTS: dict[str, float] = {"high": 1.0, "medium": 0.7, "low": 0.4}
SCOPES: list[str] = ["gemeinde", "landkreis", "bezirk", "land", "bund", "eu", "extern"]
# "upload": documents a reader uploaded by hand (mhs.sources.manual); never collected.
METHODS: list[str] = ["rss", "page", "query", "diff", "pdf", "newsletter", "api", "social", "upload"]
COLLECTED_METHODS: tuple[str, ...] = ("rss", "page", "query", "diff", "pdf")
PRIORITIES: list[str] = ["core", "thematic"]

# --- entities and the evidence graph ------------------------------------------
ENTITY_KINDS: list[str] = ["place", "organisation", "forum", "programme", "office"]
# Places are a closed set; every other kind grows as extraction meets new names.
OPEN_ENTITY_KINDS: set[str] = {"organisation", "forum", "programme", "office"}
ACTOR_KINDS: list[str] = ["authority", "provider", "forum", "church", "funder", "programme", "media", "peer", "other"]

# Direction reads "a <relation> b".
RELATIONS: dict[str, Label] = {
    "funding": Label("Förderung"),
    "commissioning": Label("Beauftragung"),
    "membership": Label("Mitgliedschaft"),
    "coordination": Label("Koordination"),
    "supervision": Label("Aufsicht"),
    "cooperation": Label("Kooperation"),
    "consultation": Label("Beratung"),
    "transfer": Label("Übertragung"),
}

# --- monitoring questions -------------------------------------------------------
DIRECTIONS: list[str] = ["for", "against"]
STRENGTH_WEIGHTS: dict[str, int] = {"weak": 1, "moderate": 2, "strong": 3}

# --- calendar -------------------------------------------------------------------
EVENT_KINDS: list[str] = ["event", "deadline", "window"]
