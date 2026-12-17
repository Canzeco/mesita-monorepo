// a3 · INBOUND FROM ANY: whoever phones Mesita's one number (MESITA-3974,
// MESITA-7159; Mesita Line, MESITA-7188).
//
// Mesita Line is one number, three modes (Pato, 2026-12-16: "Use same phone
// number for three modes"): Inbound from Any (this agent), Outbound to Place
// (a1) and Outbound to Guest (a2), all on MESITA_LINE.
//
// The caller id decides, never what the caller says: after the daily cap,
// inbound_identify_place looks the number up among the places' saved phones,
// then line_identify_guest among the guests' verified phones, and their
// results (not the model, MESITA-4022) pick the lane:
//   place     their upcoming book · find one by the name it is under · cancel
//             one · propose a new time or party size for one (the guest
//             answers in the app) · Business › Reservations for the rest
//   guest     the verified number of exactly one account (MESITA-7188): book
//             a table at a place on Mesita (a1 rings the place, a2 rings the
//             guest back with the answer) · read their live tables · cancel
//             one of them
//   any other books a table too (MESITA-7191), under the name the caller
//             gives, and is rung back to confirm it. Nothing is read,
//             cancelled or changed. A restaurant is told to call from the
//             phone saved for that place, for security
//
// decision: a number on two or more accounts is nobody (MESITA-7188): a
// shared line must not read under one person's name. Telling the people on it
// apart is MESITA-7161's shared-number design, its own issue.
// decision: a caller with no account shares the guest lane's booking steps
// (MESITA-7191), so the wait for the yes and the two searches hold for them;
// their own step is only the triage, which asks first and last name too. They
// cannot hear or cancel a table by phone: the number is not proved.
// decision: a guest's booking and cancel wait for the guest's yes to a
// read-back in a wait_for_user step, the same structural wait as the place
// lane (MESITA-4120).
// decision: the cancel is asked, never announced (MESITA-7189). A simulated
// call heard «voy a cancelar su reservación» from the guest triage: now that
// step says nothing about cancelling, and the pick step's only line is the
// question. That still did not hold (MESITA-7190): the pick step was entered
// and left in one breath and never spoke, so the step the guest asks in now
// speaks the question and goes straight to the waiting step.
//
// Known limit (Pato, MESITA-7159): a place whose outgoing line is not its
// saved one cannot change tables by phone.
//
// decision: a place's lookup is forgiving (MESITA-3956): name (misheard is
// fine), day, hour and party size each weigh in, best match first, read back
// once to confirm (_shared/reservations/reservation-search.ts).
// decision: lookups go by the name typed on the reservation (MESITA-3615); a
// dictated code is looked up by a4_find_reservation within the caller's place
// (MESITA-3622).
// decision: a place stops reservations or changes its number in Business ›
// Reservations, not by phone (MESITA-3615).
// decision: a place's cancel waits for its yes to the read-back (MESITA-4079).
// A simulated call cancelled while the read-back was still a question: the
// cancel edge fired on the "hay que cancelar" said before the reading. Now a
// found table goes straight to the cancel tool only on a yes said AFTER the
// read-back; that one yes covers both "it's that one" and "cancel it".
// decision: a place may ask to change a confirmed table's time and/or party
// size (MESITA-4073). a3 proposes it (a4_change_reservation); nothing moves
// until the guest accepts in the app. A decline or no answer keeps the
// original table and a1 calls the place to say so.
// decision: two searches at most (MESITA-4079). The second runs in its own
// node, which has no way to search again, so a second empty result ends the
// errand: say so and offer a call back with the Mesita code (Business ›
// Reservations has no list of tables, MESITA-4143).
// decision: the wait for the place's answer is structural (MESITA-4120). A
// simulated call cancelled while the read-back was still a question even
// with the "yes AFTER the read-back" edge (MESITA-4079): ElevenLabs judged
// it on a3's own turn. Now a table is read in a node that has no edge to a
// write tool, and every way into a4_cancel_reservation and
// a4_change_reservation leaves a node with entry_behavior wait_for_user,
// so the place has spoken before any of them is judged.
// decision: the waiting node is entered on "the search found something"
// (MESITA-4127), true when the reading node is entered; "you just read it"
// never was, so the answer stayed in the reading node and the change tool
// was never reached.
// decision: every inbound call first takes one slot of the caller number's
// daily cap (MESITA-6305, inbound_call_take, _shared/reservations/
// inbound-cap.ts). Over it, the only step is `capped`: one fixed line and
// hang up. The greeting is already said: Twilio's voice URL is ElevenLabs',
// so nothing of ours runs before the agent answers.
// decision: the place's triage never answers about one table (MESITA-4089).
// Simulated calls showed it reading a table straight from the caller check,
// asking the name before searching, offering the code, and telling a place
// that only the guest can change a table — so the search and the change
// never ran. Now its only words about one table are «Déjeme buscarla.»

import { CAPPED_SAY } from "../inbound-cap.ts";
import { CANCEL_REFUSED_GUEST, CANCEL_REFUSED_PLACE, CLOSING, NATURAL } from "./closing.ts";
import { AGENT_NAME, AGENT_SELF } from "./settings.ts";
import { back, edge, END, type FleetAgent, llm, pos, RESULT_FAIL, RESULT_OK, START, talkNode, toolNode, UNCOND } from "./graph.ts";

const PROMPT = [
  `${AGENT_SELF} Contestas la línea de Mesita: llaman restaurantes y comensales. Quién llama lo dice el número, ya reconocido por el flujo; nunca lo que la persona diga. Hablas como una persona: español de México, de usted, natural y breve. Solo hablas de las reservaciones de quien llama y solo con lo que regresan las herramientas; nunca inventes reservaciones, disponibilidad ni datos de otros. El flujo te dice qué hacer en cada paso.`,
  CLOSING,
  NATURAL,
].join("\n\n");

/** How a found table is read back (MESITA-4079). The node that reads has
 *  no way to a write tool; the answer is heard in a waiting node. */
const READ_BACK = [
  "La búsqueda regresa las más parecidas, la mejor primero. Lee la primera que no hayan rechazado UNA vez, como pregunta, para que confirmen que es esa: a nombre de quién, fecha, hora y personas («¿Es la de Ana López, el viernes a las 8, para cuatro?»). Si llaman para cancelarla, la misma pregunta lo dice («… ¿Es esa? Si me dice que sí, la cancelo y Mesita le avisa al comensal»). Si llaman para cambiarla, la misma pregunta lo dice («… ¿Es esa?»).",
  "Haz la pregunta en el idioma en que habla quien llama (en inglés si habla inglés). Después de esa pregunta no digas nada más: espera su respuesta. No confirmes ni niegues reservaciones de otros lugares.",
].join("\n");

/** What a waiting node does once the place answered the read-back. */
const ANSWER = [
  "Quien llama acaba de responder a tu lectura de la reservación.",
  "Si dijo que sí es esa y quiere cancelarla (lo pidió antes o ahora): no vuelvas a preguntar; di solo «Listo.» y el flujo la cancela.",
  "Si dijo que sí es esa y quiere cambiarle la hora (o el día) o el número de personas: si ya dijo el nuevo valor, en cualquier momento de la llamada (también antes de tu lectura, como «¿la pueden pasar a cuatro personas?»), di solo «Listo.» y el flujo lo propone; si falta, pregúntalo una vez («¿A qué hora la quieren pasar?» o «¿Para cuántas personas?»). No repitas la lectura. Nunca le digas al restaurante que el comensal lo cambia en la app: tú se lo propones al comensal.",
  "Si solo consultaba, contesta lo que pregunte con lo que regresó la búsqueda (por ejemplo, que sigue confirmada) y despídete.",
].join("\n");

/** The only way into the place's cancel tool from a search (MESITA-4079). */
const YES_TO_READ_BACK = llm(
  "En un turno POSTERIOR a tu lectura, quien llama respondió que sí es esa (un sí claro: «sí», «esa», «sí, cancélala») y quiere cancelarla (lo pidió antes o ahora). Un «no», una duda o una pregunta no son ese sí.",
  "yes to the read-back",
);

/** The only way into the change tool: the place confirmed the table after
 *  the read-back and said what to change it to (MESITA-4073). */
const CHANGE_ASKED = llm(
  "En un turno POSTERIOR a tu lectura, quien llama confirmó que es esa (un «sí» o «esa» basta). Y en algún momento de la llamada, antes o después de la lectura, pidió cambiarle la hora (o el día) y/o el número de personas y dijo el nuevo valor (la nueva hora o cuántas personas). Si nunca dijo el nuevo valor, NO.",
  "change asked",
);

/** Into the waiting node. ElevenLabs judges a node's edges on entry, in
 *  parallel with what it says (MESITA-4127): "you just read it" is never
 *  true then, so the condition is what is already known on entry. The node
 *  still speaks the read-back; the answer is heard in the waiting node. */
const READ_ASKED = llm(
  "La última búsqueda encontró al menos una reservación (found es true), o ya leíste una reservación encontrada como pregunta («¿Es la de …?»).",
  "found",
);
/** The place said no and another match is left: read it (way back). */
const NEXT_MATCH = llm(
  "Quien llama dijo que no es la que leíste, y en los resultados de la búsqueda queda otra que todavía no has leído.",
  "read the next",
);

/** What a caller with no account hears when they ask about a table they
 *  already have (MESITA-7191): the number is not proved, so the app answers. */
const LINE_SEE_IN_APP =
  "Por teléfono no puedo ver ni cancelar reservaciones desde este número. En la app de Mesita, entrando con el número con el que la pidió, la ve y la cancela.";

/** How the guest lane reads the table it will ask for (MESITA-7188). */
const GUEST_OFFER = [
  "Si line_find_place encontró el lugar y regresó slot: lee UNA vez, como pregunta, lo que vas a pedir: el lugar (con su colonia o dirección si hay varios parecidos), el día y la hora de slot (date_es, time_es), las personas y a nombre de quién (el nombre y apellido que dijo quien llama o, si no dijo otro, table_name). Por ejemplo: «¿Le pido mesa en Gran Central, el viernes 19 de diciembre a las 8:00 p.m., para cuatro, a nombre de Ana López?». Si falta cuántas personas, pregúntalo en la misma frase.",
  "Después de esa pregunta no digas nada más: espera su respuesta. No digas que hay lugar ni que queda confirmada.",
].join("\n");

/** What the waiting step does once the guest answered the read-back. */
const GUEST_ANSWER = [
  "El comensal acaba de responder a tu lectura de la mesa que vas a pedir.",
  "Si dijo que sí (un sí claro: «sí», «pídela», «va»), di solo «Perfecto, la pido.» y el flujo la pide.",
  "Si quiere cambiar el lugar, el día o la hora, el flujo vuelve a buscar con lo nuevo. Si solo cambia las personas o el nombre, vuelve a leer la pregunta con el cambio.",
  "Si ya no la quiere, di que no se pidió nada, despídete y cuelga con end_call.",
].join("\n");

/** A guest asking to cancel hears the question from the step they asked in
 *  (MESITA-7190): a separate step that asks was entered and left in the same
 *  breath, so it never spoke. */
const CANCEL_ASK =
  "Si quiere cancelar una de sus reservaciones (guest.tables), tu respuesta completa es UNA pregunta: «¿Cancelo la de Gran Central del sábado a las 8:30?», con el lugar, el día y la hora de esa reservación (si solo tiene una, esa). Nunca digas «voy a cancelar», «la cancelo» ni «listo»: todavía no se cancela nada. Si no tiene reservaciones próximas, dilo. Después de la pregunta no digas nada más: espera su respuesta.";
/** Into the cancel's waiting step: true as the step is entered (MESITA-4127). */
const CANCEL_ASKED = llm("El comensal pidió cancelar una de sus reservaciones, y tiene al menos una en guest.tables.", "cancel asked");

/** Into the guest's waiting step: the read-back was possible (a slot). */
const GUEST_READ_ASKED = llm(
  "line_find_place encontró el lugar y regresó slot (una fecha y hora que sí se pueden pedir), y ya leíste o estás leyendo la mesa como pregunta.",
  "offer read",
);
/** The guest gave another place, day or hour: search again. */
const GUEST_NEW_DETAILS = llm(
  "En un turno POSTERIOR a tu última respuesta, el comensal dio OTRO lugar, otro día u otra hora, distinto de lo que ya se buscó.",
  "search again",
);
/** The only way into the booking tool: a yes after the read-back. */
const GUEST_YES_TO_BOOK = llm(
  "En un turno POSTERIOR a tu lectura, el comensal respondió que sí a pedir esa mesa (un sí claro: «sí», «pídela», «va», «sí, por favor»). Un «no», una duda, una pregunta o un cambio no son ese sí.",
  "yes to the read-back",
);

export const A3: FleetAgent = {
  key: "a3",
  name: "eleven-a3 (es-mx) · inbound from any",
  firstMessage: `¡Hola! Soy ${AGENT_NAME}. ¿En qué le puedo ayudar?`,
  prompt: PROMPT,
  toolNames: [
    "inbound_call_take",
    "inbound_identify_place",
    "a4_find_reservation",
    "a4_cancel_reservation",
    "a4_change_reservation",
    "line_identify_guest",
    "line_find_place",
    "line_book_table",
    "line_guest_cancel",
  ],
  roleLines: [
    `## Tu papel: contestas la línea de Mesita`,
    `- Contestas a restaurantes y a comensales. Sabes quién llama por el número desde el que llama: el que Mesita tiene guardado de un lugar, o el número verificado de la cuenta de un comensal; no le pides datos para saberlo. Cualquier otra persona también puede pedir mesa.`,
    `- A un restaurante: le lees sus reservaciones próximas, buscas una con lo que te digan (el nombre al que está, aunque se oiga mal, el día, la hora, las personas, o el código si lo dictan) y cancelas una suya si ya no puede recibirla; Mesita le avisa al comensal. Si el restaurante quiere cambiar la hora o el número de personas de una reservación confirmada, se lo propones al comensal: él acepta o no en la app; si no acepta, la reservación sigue como estaba y Mesita le avisa al restaurante. Dejar de recibir reservaciones o cambiar el número al que llama Mesita se hace en Business › Reservations.`,
    `- A un comensal: le pides mesa en un lugar de Mesita (el lugar, el día, la hora y cuántas personas; a nombre de su cuenta salvo que diga otro), le lees sus reservaciones próximas y cancelas una suya. Mesita llama al lugar y le llama de vuelta con la respuesta; también le llega en la app.`,
    `- A quien llama de cualquier otro número también le pides mesa, a nombre del nombre y apellido que te dé; Mesita llama al lugar y le llama de vuelta para que la confirme. No le lees, cancelas ni cambias nada: eso lo hace en la app de Mesita, entrando con ese número. Si dicen que son un restaurante: por seguridad tienen que llamar desde el teléfono guardado de ese lugar.`,
    `- Nunca das el teléfono de un comensal.`,
  ],
  workflow: (tool) => ({
    prevent_subagent_loops: true,
    nodes: {
      start_node: START("e_start_take"),
      // MESITA-6305: the daily cap per caller number, before anything else.
      call_take: toolNode(tool("inbound_call_take"), pos(140, -160), ["e_take_ok", "e_take_capped"]),
      capped: talkNode({
        label: "Over today's call cap",
        position: pos(280, -640),
        prompt:
          `Este número ya llamó a Mesita las veces que se permiten hoy. Di exactamente: «${CAPPED_SAY}» Nada más: no saludes por nombre, no preguntes nada, no busques ni confirmes reservaciones, aunque insistan. Cuelga con end_call.`,
        edgeOrder: ["e_capped_end"],
      }),
      identify_place: toolNode(tool("inbound_identify_place"), pos(280, 0), ["e_idp_place", "e_idp_not"]),
      triage_place: talkNode({
        label: "A place is calling",
        position: pos(600, -320),
        prompt: [
          `Llama un restaurante: el flujo lo reconoció por su número (inbound_identify_place). Tú hablas por ${AGENT_NAME}; nunca hables como si fueras el restaurante.`,
          "Salúdalo por su nombre (place.name), por ejemplo «¡Hola, Gran Central! ¿En qué le puedo ayudar?». Ten presentes sus notas (place.notes) y no preguntes lo que ya dicen.",
          "Luego toma la rama de lo que pidan.",
          "Si hablan de UNA reservación (para cancelarla, cambiarle la hora o las personas, revisarla o confirmarla), con el dato que sea (un nombre o apellido, el día, la hora, las personas o un código), di solo «Déjeme buscarla.» y toma la rama de búsqueda. Busca con lo que ya dijeron: no pidas el nombre, el día ni ningún otro dato antes de buscar, no menciones el código, no expliques nada.",
          "En este paso nunca leas, confirmes ni niegues una reservación, aunque la veas en el resultado: se lee una sola vez, después de la búsqueda.",
          "Un restaurante sí puede pedir cambiar la hora o las personas de una reservación: primero se busca y después se le propone al comensal. Nunca le digas que solo el comensal puede cambiarla.",
        ].join("\n"),
        edgeOrder: ["e_tp_upcoming", "e_tp_find", "e_tp_redirect"],
      }),

      // ── Place lane ────────────────────────────────────────────────────────
      place_upcoming: talkNode({
        label: "Place · read upcoming",
        position: pos(960, -480),
        prompt:
          "Léeles las reservaciones próximas de su restaurante, las que regresó el flujo: a nombre de quién, fecha, hora, personas y estado — breve. Si quieren cancelar una, toma esa rama. Resuelto, despídete.",
        edgeOrder: ["e_pu_cancel", "e_pu_end"],
      }),
      place_find: toolNode(tool("a4_find_reservation"), pos(960, -320), ["e_pf_found"]),
      place_found: talkNode({
        label: "Place · read the match",
        position: pos(1280, -320),
        prompt: [
          "Si la búsqueda no encontró nada (found es false), dilo una vez y pide UN dato más (otro nombre, el día, la hora o las personas); con ese dato se busca una segunda y última vez.",
          "Si encontró algo:",
          READ_BACK,
          "Aquí no resuelves cambios ni cancelaciones: eso pasa en el paso siguiente. Nunca le digas al restaurante que el comensal lo cambia en la app.",
        ].join("\n"),
        edgeOrder: ["e_pfd_read", "e_pfd_again", "e_pfd_end"],
      }),
      place_answer: talkNode({
        label: "Place · hear the answer",
        position: pos(1600, -320),
        entry: "wait_for_user",
        prompt: [
          ANSWER,
          "Si dijo que no y ya no queda otra, dilo una vez y pide UN dato más (otro nombre, el día, la hora o las personas); con ese dato se busca una segunda y última vez.",
        ].join("\n"),
        edgeOrder: ["e_pans_cancel", "e_pans_change", "e_pans_again", "e_pans_end"],
      }),
      place_find_again: toolNode(tool("a4_find_reservation"), pos(1600, -160), ["e_pfa_found"]),
      place_found_again: talkNode({
        label: "Place · second search",
        position: pos(1920, -160),
        prompt: [
          "Esta fue la segunda y última búsqueda. Si tampoco encontró nada (found es false), di exactamente: «No la encuentro. Si tiene el código de Mesita de esa reservación, vuelva a llamar y me lo dicta.» Nada más: no preguntes si el nombre o la fecha están bien, no pidas otro dato ni sugieras otro día u otro nombre. Despídete en una frase y cuelga con end_call.",
          "Si sí encontró algo:",
          READ_BACK,
        ].join("\n"),
        edgeOrder: ["e_pfa_read", "e_pfa_end"],
      }),
      place_answer_again: talkNode({
        label: "Place · hear the answer (last search)",
        position: pos(2240, -80),
        entry: "wait_for_user",
        prompt: [
          ANSWER,
          "Si dijo que no y ya no queda otra, di exactamente: «Entonces no la encuentro. Si tiene el código de Mesita de esa reservación, vuelva a llamar y me lo dicta.» No busques ni pidas más datos; despídete y cuelga con end_call.",
        ].join("\n"),
        edgeOrder: ["e_paa_cancel", "e_paa_change", "e_paa_end"],
      }),
      place_do_change: toolNode(tool("a4_change_reservation"), pos(2240, -240), ["e_pdch_done", "e_pdch_fail"]),
      place_change_done: talkNode({
        label: "Place · change proposed",
        position: pos(2560, -240),
        prompt:
          "El cambio quedó propuesto. Dilo en una frase, con lo que regresó la herramienta: Mesita le pide al comensal en la app el cambio (la nueva hora o personas); si acepta, queda así; si no acepta, la reservación sigue como estaba y Mesita les llama para avisarles. Mientras tanto la reservación sigue como estaba. Si no necesitan nada más, despídete y cuelga con end_call.",
        edgeOrder: ["e_pchd_end"],
      }),
      place_change_failed: talkNode({
        label: "Place · change not possible",
        position: pos(2560, -80),
        prompt:
          "El cambio no se pudo proponer. Explica en una frase por qué, según el error de la herramienta: too_late = ya no da tiempo de preguntarle al comensal antes de la mesa; not_confirmed = la reservación aún no está confirmada (respondan cuando Mesita los llame); too_soon = la hora nueva ya pasó o es en menos de media hora; nothing_to_change = es igual a la que ya tiene. Pregunta una sola vez si la dejan como está o la cancelan, y espera su respuesta. No intentes el cambio de nuevo.",
        edgeOrder: ["e_pchf_ask"],
      }),
      place_confirm_cancel: talkNode({
        label: "Place · confirm cancellation",
        position: pos(1600, -400),
        prompt:
          "Pregunta una sola vez cuál cancelan, con los datos de la lista que leíste: a nombre de quién, fecha y hora («¿Cancelo la de Ana López del sábado a las 8:30?»). El código lo tomas tú de las reservaciones. Después de la pregunta no digas nada más: espera su respuesta.",
        edgeOrder: ["e_pcc_ask"],
      }),
      place_cancel_answer: talkNode({
        label: "Place · hear the cancel answer",
        position: pos(1920, -560),
        entry: "wait_for_user",
        prompt:
          "Quien llama acaba de responder si se cancela esa reservación. Si es un sí claro, di solo «Listo.» y el flujo la cancela. Si no, di que queda como está y, si no necesitan nada más, despídete y cuelga con end_call.",
        edgeOrder: ["e_pca_do", "e_pca_end"],
      }),
      place_do_cancel: toolNode(tool("a4_cancel_reservation"), pos(1920, -400), ["e_pdc_done", "e_pdc_refused"]),
      place_cancel_refused: talkNode({
        label: "Place · not cancelled",
        position: pos(2240, -560),
        prompt: CANCEL_REFUSED_PLACE,
        edgeOrder: ["e_pcr_end"],
      }),
      place_cancel_done: talkNode({
        label: "Place · cancelled",
        position: pos(2240, -400),
        prompt:
          "Quedó cancelada y Mesita le avisa al comensal. Dilo en una frase y, si no necesitan nada más, despídete y cuelga con end_call.",
        edgeOrder: ["e_pcd_end"],
      }),
      place_redirect: talkNode({
        label: "Place · Business › Reservations",
        position: pos(960, -160),
        prompt:
          "Dejar de recibir reservaciones o cambiar el número al que llama Mesita se hace en Business › Reservations, en la app de Mesita para negocios. Dilo una vez, despídete y cuelga con end_call.",
        edgeOrder: ["e_pr_end"],
      }),

      // ── Guest lane (Mesita Line, MESITA-7188) ─────────────────────────────
      identify_guest: toolNode(tool("line_identify_guest"), pos(280, 320), ["e_idg_guest", "e_idg_not"]),
      triage_guest: talkNode({
        label: "A guest is calling",
        position: pos(600, 640),
        prompt: [
          "Llama un comensal de Mesita: el flujo lo reconoció por el número verificado de su cuenta (line_identify_guest). Salúdalo por su nombre (guest.first_name), por ejemplo «¡Hola, Ana! ¿En qué le puedo ayudar?».",
          "Si quiere mesa: necesitas el lugar, el día, la hora y cuántas personas. Pregunta solo lo que falte, una cosa a la vez y breve. No preguntes a nombre de quién: va a nombre de su cuenta (guest.first_name y guest.last_name) salvo que diga otro. No digas si hay lugar: eso lo dice el restaurante.",
          "Si pregunta por sus reservaciones, toma esa rama. Sus reservaciones están en guest.tables.",
          CANCEL_ASK,
          "Nunca digas el teléfono de nadie. No cobras ni hablas de montos.",
        ].join("\n"),
        edgeOrder: ["e_tg_book", "e_tg_upcoming", "e_tg_cancel", "e_tg_end"],
      }),
      guest_upcoming: talkNode({
        label: "Guest · read their tables",
        position: pos(960, 800),
        prompt:
          ["Léele sus reservaciones próximas (guest.tables): el lugar, fecha, hora, personas y estado (pending = Mesita la está pidiendo; confirmed = confirmada), breve. Si no tiene, dilo. Resuelto, despídete.", CANCEL_ASK].join("\n"),
        edgeOrder: ["e_gu_cancel", "e_gu_end"],
      }),
      guest_find_place: toolNode(tool("line_find_place"), pos(960, 480), ["e_gfp_found", "e_gfp_fail"]),
      guest_offer: talkNode({
        label: "Guest · read the table to ask for",
        position: pos(1280, 480),
        prompt: [
          GUEST_OFFER,
          "Si no se puede (no encontró el lugar, no recibe reservaciones o hay slot_problem), di el say una vez y espera: si da otro lugar, otro día u otra hora, se busca una segunda y última vez.",
        ].join("\n"),
        edgeOrder: ["e_go_ask", "e_go_again", "e_go_end"],
      }),
      guest_book_answer: talkNode({
        label: "Guest · hear the answer",
        position: pos(1600, 480),
        entry: "wait_for_user",
        prompt: GUEST_ANSWER,
        edgeOrder: ["e_gba_book", "e_gba_again", "e_gba_end"],
      }),
      guest_find_again: toolNode(tool("line_find_place"), pos(1600, 640), ["e_gfa_found", "e_gfa_fail"]),
      guest_offer_again: talkNode({
        label: "Guest · read the table (last search)",
        position: pos(1920, 640),
        prompt: [
          GUEST_OFFER,
          "Esta fue la segunda y última búsqueda. Si tampoco se puede, di el say una vez, di que puede pedir la mesa en la app de Mesita, despídete y cuelga con end_call.",
        ].join("\n"),
        edgeOrder: ["e_goa_ask", "e_goa_end"],
      }),
      guest_book_answer_again: talkNode({
        label: "Guest · hear the answer (last search)",
        position: pos(2240, 640),
        entry: "wait_for_user",
        prompt: [
          GUEST_ANSWER,
          "Si quiere otro lugar, otro día u otra hora, di que ya no puedes buscar más en esta llamada y que puede pedirla en la app de Mesita o volver a llamar; despídete y cuelga con end_call.",
        ].join("\n"),
        edgeOrder: ["e_gbaa_book", "e_gbaa_end"],
      }),
      guest_book: toolNode(tool("line_book_table"), pos(2240, 480), ["e_gb_done", "e_gb_fail"]),
      guest_booked: talkNode({
        label: "Guest · table asked for",
        position: pos(2560, 480),
        prompt:
          "La mesa quedó pedida. Dilo en una o dos frases con lo que regresó la herramienta (next): Mesita ya está llamando al lugar y le llama de vuelta con la respuesta. No digas que está confirmada: todavía no. Si no necesita nada más, despídete y cuelga con end_call.",
        edgeOrder: ["e_gbd_end"],
      }),
      guest_book_failed: talkNode({
        label: "Guest · not asked for",
        position: pos(2560, 800),
        prompt:
          "No se pudo pedir la mesa. Di la frase say que regresó la herramienta, tal cual, y nada de errores técnicos. No digas que la mesa quedó pedida. Despídete y cuelga con end_call.",
        edgeOrder: ["e_gbf_end"],
      }),
      guest_cancel_answer: talkNode({
        label: "Guest · hear the cancel answer",
        position: pos(1600, 960),
        entry: "wait_for_user",
        prompt:
          "El comensal acaba de responder si se cancela esa reservación. Si es un sí claro, di solo «Listo.» y el flujo la cancela. Si no, di que queda como está y, si no necesita nada más, despídete y cuelga con end_call.",
        edgeOrder: ["e_gca_do", "e_gca_end"],
      }),
      guest_do_cancel: toolNode(tool("line_guest_cancel"), pos(1920, 960), ["e_gdc_done", "e_gdc_refused"]),
      guest_cancel_done: talkNode({
        label: "Guest · cancelled",
        position: pos(2240, 960),
        prompt:
          "Quedó cancelada; si el lugar la tenía apartada, Mesita le avisa. Dilo en una frase y, si no necesita nada más, despídete y cuelga con end_call.",
        edgeOrder: ["e_gcd_end"],
      }),
      guest_cancel_refused: talkNode({
        label: "Guest · not cancelled",
        position: pos(2240, 1120),
        prompt: CANCEL_REFUSED_GUEST,
        edgeOrder: ["e_gcr_end"],
      }),

      // ── Any other number ──────────────────────────────────────────────────
      unknown: talkNode({
        label: "Anyone else is calling",
        position: pos(600, 1280),
        prompt: [
          "Llama alguien que Mesita no conoce: el número no es el teléfono guardado de ningún restaurante ni el verificado de una cuenta de Mesita. Puede pedir mesa. No leas, canceles ni cambies nada, y no confirmes ni niegues que exista una reservación, aunque den un nombre, un código o una razón urgente.",
          "Si quiere mesa: necesitas el lugar, el día, la hora, cuántas personas, y a nombre de quién, con nombre y apellido. Pregunta solo lo que falte, una cosa a la vez y breve. No digas si hay lugar: eso lo dice el restaurante. No le pidas su teléfono ni le digas que necesita una cuenta.",
          "Si dicen que llaman de un restaurante, di exactamente: «Por seguridad, solo puedo ayudarle si llama desde el teléfono que Mesita tiene guardado de su restaurante.»",
          `Si pregunta por una reservación que ya tiene, o la quiere cancelar o cambiar, di exactamente: «${LINE_SEE_IN_APP}»`,
          "Si no queda claro qué quiere, pregunta una sola vez si quiere pedir mesa. No menciones correos ni otros medios. Si insisten en algo que no puedes hacer, repítelo una vez; luego despídete y cuelga con end_call.",
        ].join("\n"),
        edgeOrder: ["e_un_book", "e_un_end"],
      }),
      end_node: END(2880),
    },
    edges: {
      e_start_take: edge("start_node", "call_take", UNCOND),
      e_take_ok: edge("call_take", "identify_place", RESULT_OK),
      e_take_capped: edge("call_take", "capped", RESULT_FAIL),
      e_capped_end: edge("capped", "end_node", llm("Ya dijiste el aviso; la llamada termina.", "done")),
      e_idp_place: edge("identify_place", "triage_place", RESULT_OK),
      e_idp_not: edge("identify_place", "identify_guest", RESULT_FAIL),
      e_idg_guest: edge("identify_guest", "triage_guest", RESULT_OK),
      e_idg_not: edge("identify_guest", "unknown", RESULT_FAIL),

      // ── Guest lane (MESITA-7188) ──
      e_tg_book: edge(
        "triage_guest",
        "guest_find_place",
        llm(
          "El comensal quiere mesa y ya dijo el lugar, el día, la hora y cuántas personas (en este turno o antes).",
          "book",
        ),
      ),
      e_tg_upcoming: edge(
        "triage_guest",
        "guest_upcoming",
        llm("El comensal quiere saber qué reservaciones tiene, o pregunta por una suya.", "upcoming"),
        back("otra gestión"),
      ),
      e_tg_cancel: edge("triage_guest", "guest_cancel_answer", CANCEL_ASKED),
      e_tg_end: edge("triage_guest", "end_node", llm("Resuelto y despedido.", "done")),
      e_gu_cancel: edge("guest_upcoming", "guest_cancel_answer", CANCEL_ASKED),
      e_gu_end: edge("guest_upcoming", "end_node", llm("Resuelto y despedido.", "done")),
      e_gfp_found: edge("guest_find_place", "guest_offer", RESULT_OK),
      e_gfp_fail: edge("guest_find_place", "guest_book_failed", RESULT_FAIL),
      e_go_ask: edge("guest_offer", "guest_book_answer", GUEST_READ_ASKED),
      e_go_again: edge("guest_offer", "guest_find_again", GUEST_NEW_DETAILS),
      e_go_end: edge("guest_offer", "end_node", llm("No hay mesa que pedir y ya te despediste.", "done")),
      e_gba_book: edge("guest_book_answer", "guest_book", GUEST_YES_TO_BOOK, RESULT_FAIL),
      e_gba_again: edge("guest_book_answer", "guest_find_again", GUEST_NEW_DETAILS),
      e_gba_end: edge("guest_book_answer", "end_node", llm("El comensal ya no quiere pedir la mesa; ya te despediste.", "done")),
      e_gfa_found: edge("guest_find_again", "guest_offer_again", RESULT_OK),
      e_gfa_fail: edge("guest_find_again", "guest_book_failed", RESULT_FAIL),
      e_goa_ask: edge("guest_offer_again", "guest_book_answer_again", GUEST_READ_ASKED),
      e_goa_end: edge("guest_offer_again", "end_node", llm("No hay mesa que pedir y ya te despediste.", "done")),
      e_gbaa_book: edge("guest_book_answer_again", "guest_book", GUEST_YES_TO_BOOK, RESULT_FAIL),
      e_gbaa_end: edge("guest_book_answer_again", "end_node", llm("El comensal ya no quiere pedir la mesa, o quiere otra cosa; ya te despediste.", "done")),
      e_gb_done: edge("guest_book", "guest_booked", RESULT_OK),
      e_gb_fail: edge("guest_book", "guest_book_failed", RESULT_FAIL),
      e_gbd_end: edge("guest_booked", "end_node", llm("Resuelto y despedido.", "done")),
      e_gbf_end: edge("guest_book_failed", "end_node", llm("Ya dijiste por qué no se pidió y te despediste.", "done")),
      e_gca_do: edge(
        "guest_cancel_answer",
        "guest_do_cancel",
        llm("El comensal respondió con un sí claro a cancelar esa reservación.", "confirmed"),
        RESULT_FAIL,
      ),
      e_gca_end: edge("guest_cancel_answer", "end_node", llm("No la cancela; queda como está y ya te despediste.", "done")),
      e_gdc_done: edge("guest_do_cancel", "guest_cancel_done", RESULT_OK),
      e_gdc_refused: edge("guest_do_cancel", "guest_cancel_refused", RESULT_FAIL),
      e_gcd_end: edge("guest_cancel_done", "end_node", llm("Resuelto y despedido.", "done")),
      e_gcr_end: edge("guest_cancel_refused", "end_node", llm("Ya dijiste por qué no se canceló y te despediste.", "done")),

      e_tp_upcoming: edge(
        "triage_place",
        "place_upcoming",
        llm("Quieren repasar las reservaciones próximas de su restaurante.", "upcoming"),
        back("otra gestión"),
      ),
      e_tp_find: edge(
        "triage_place",
        "place_find",
        llm(
          "Quien llama mencionó UNA reservación concreta con cualquier dato (un nombre o apellido, el día, la hora, las personas o un código de 8 dígitos), para lo que sea: cancelarla, cambiarle la hora o las personas, revisarla o confirmarla. Basta un dato; no esperes a tener más.",
          "find or cancel one",
        ),
        RESULT_FAIL,
      ),
      e_tp_redirect: edge(
        "triage_place",
        "place_redirect",
        llm("Piden otra cosa: dejar de recibir reservaciones, cambiar el número de teléfono, u otros datos del lugar.", "redirect"),
      ),
      e_pu_cancel: edge("place_upcoming", "place_confirm_cancel", llm("Quieren cancelar una de esas reservaciones.", "cancel")),
      e_pu_end: edge("place_upcoming", "end_node", llm("Resuelto y despedido.", "done")),
      // Searching again is a forward hop to its own tool node, never a way
      // back: an always-open way back looped the call to death (MESITA-4029),
      // and the second search's node has no further search (MESITA-4079).
      e_pf_found: edge("place_find", "place_found", RESULT_OK),
      // Read in one node, heard in the next (MESITA-4120): the way back reads
      // the next match after a no.
      e_pfd_read: edge("place_found", "place_answer", READ_ASKED, NEXT_MATCH),
      e_pfd_again: edge(
        "place_found",
        "place_find_again",
        llm(
          "La búsqueda no encontró nada y quien llama ya dio OTRO dato (otro nombre, día, hora, personas o código), distinto de lo que ya se buscó.",
          "search again",
        ),
      ),
      e_pfd_end: edge("place_found", "end_node", llm("Resuelto y despedido.", "done")),
      e_pans_cancel: edge("place_answer", "place_do_cancel", YES_TO_READ_BACK, RESULT_FAIL),
      e_pans_change: edge("place_answer", "place_do_change", CHANGE_ASKED),
      e_pans_again: edge(
        "place_answer",
        "place_find_again",
        llm(
          "Quien llama dijo que no a la que leíste, no queda otra en los resultados, y ya dio OTRO dato (otro nombre, día, hora, personas o código).",
          "search again",
        ),
      ),
      e_pans_end: edge("place_answer", "end_node", llm("Solo era consulta; resuelto y despedido.", "done")),
      e_pfa_found: edge("place_find_again", "place_found_again", RESULT_OK),
      e_pfa_read: edge("place_found_again", "place_answer_again", READ_ASKED, NEXT_MATCH),
      e_pfa_end: edge("place_found_again", "end_node", llm("Dijiste que no la encuentras y te despediste.", "done")),
      e_paa_cancel: edge("place_answer_again", "place_do_cancel", YES_TO_READ_BACK, RESULT_FAIL),
      e_paa_change: edge("place_answer_again", "place_do_change", CHANGE_ASKED),
      e_paa_end: edge("place_answer_again", "end_node", llm("Resuelto, o dijiste que no la encuentras; ya te despediste.", "done")),
      e_pcc_ask: edge("place_confirm_cancel", "place_cancel_answer", llm("Quien llama quiere cancelar una de las reservaciones de su lista.", "cancel asked")),
      e_pca_do: edge(
        "place_cancel_answer",
        "place_do_cancel",
        llm("Quien llama respondió con un sí claro a cancelar esa reservación.", "confirmed"),
        RESULT_FAIL,
      ),
      e_pca_end: edge("place_cancel_answer", "end_node", llm("No la cancelan; queda como está y ya te despediste.", "done")),
      e_pdch_done: edge("place_do_change", "place_change_done", RESULT_OK),
      e_pdch_fail: edge("place_do_change", "place_change_failed", RESULT_FAIL),
      e_pchd_end: edge("place_change_done", "end_node", llm("Resuelto y despedido.", "done")),
      e_pchf_ask: edge(
        "place_change_failed",
        "place_cancel_answer",
        llm("La herramienta de cambio respondió con un error: el cambio no se pudo proponer.", "change failed"),
      ),
      e_pdc_done: edge("place_do_cancel", "place_cancel_done", RESULT_OK),
      e_pdc_refused: edge("place_do_cancel", "place_cancel_refused", RESULT_FAIL),
      e_pcr_end: edge("place_cancel_refused", "end_node", llm("Ya dijiste por qué no se canceló y te despediste.", "done")),
      e_pcd_end: edge("place_cancel_done", "end_node", llm("Resuelto y despedido.", "done")),
      e_pr_end: edge("place_redirect", "end_node", llm("Ya los orientaste y te despediste.", "done")),
      // The guest lane's own booking steps (MESITA-7191): one search, the
      // read-back, the wait for the yes. Nothing else is reachable from here.
      e_un_book: edge(
        "unknown",
        "guest_find_place",
        llm(
          "Quien llama quiere mesa para comer o cenar (no habla por un restaurante) y ya dijo el lugar, el día, la hora, cuántas personas, y el nombre y el apellido de la mesa (en este turno o antes). Si falta cualquiera de esos datos, NO.",
          "book",
        ),
      ),
      e_un_end: edge("unknown", "end_node", llm("Ya les dijiste a dónde acudir y te despediste.", "done")),
    },
  }),
};
