// a1 · outbound to the PLACE: books (or moves, or cancels) a table for a guest.
//
// Call variables: venue_name, guest_name (the name typed on the reservation),
// party_size, reservation_date, reservation_time, special_requests (the
// guest's notes), venue_notes (place notes: what earlier calls taught about
// this place, MESITA-3955; may be empty; on the call after one whose result
// Mesita never read it opens with "ask first whether the table is already
// noted", MESITA-5561), reference_code, run_id, call_context
// (booking | modification | cancellation | offer_release | change_declined |
// offer_taken), modification_of_date/_time, venue_alternatives (offer_release:
// the options; change_declined: the change the place asked for, MESITA-4073;
// offer_taken: the offers the guest did not take, MESITA-5918),
// window_from/window_to (the guest's time window, MESITA-3957; empty = exact)
// and seating ("adentro" · "afuera" · "en la barra"; empty = no preference).
// `venue_*` are wire keys the engine sends; they
// change only together with the engine (internal-reservation-call-place).
//
// Engine truth this graph encodes: an ANSWERED call that ends without
// a1_report_outcome is unread: the engine counts it as no answer and calls
// again while attempts remain (MESITA-5561), so every spoken booking path
// funnels through exactly one report node before the farewell.
// unreachable is retried like a no-answer; machine (a menu, a recording or a
// voicemail answered and no person came on, MESITA-5859) IS a no-answer to
// the engine; wrong_number is terminal. On a notice (cancellation,
// offer_release, change_declined, offer_taken) a1 reports only `machine`, and
// on offer_taken also `declined` when the place says the time the guest took
// is not free any more: the engine reads both from the transcript (MESITA-5890,
// MESITA-5918).
//
// decision: a1 presses no keys. It has no keypad tool, so at a phone menu it
// waits on the line for a person; a menu that never hands over is `machine`.
//
// decision (MESITA-7159): every wait is bounded. A line where nobody speaks
// gets one question and is `machine`. "Please hold" gets one silent wait
// (skip_turn, settings.ts HOLD_WAIT_SECONDS), then one question; nobody back
// is `unreachable`. Both count as no answer.
//
// decision (MESITA-7159): while a table or offered times stand, a1 leaves
// Mesita's number before goodbye, unasked: to change or cancel, the place
// calls it from the phone a1 rang, the only one a3 recognises. It never gives
// the guest's phone, nor says it has one (MESITA-3615): Mesita relays.

import { CLOSING, NATURAL } from "./closing.ts";
import { AGENT_NAME, AGENT_SELF, MESITA_LINE_SPOKEN } from "./settings.ts";
import {
  edge,
  END,
  type FleetAgent,
  llm,
  pos,
  RESULT_FAIL,
  RESULT_OK,
  START,
  talkNode,
  toolNode,
  UNCOND,
} from "./graph.ts";

/** Mesita's number, left with the place word for word. */
const LEAVE_LINE =
  `«Para cambiar o cancelar esta mesa, llamen a Mesita al ${MESITA_LINE_SPOKEN}, desde este teléfono del restaurante.»`;

const PROMPT = [
  `${AGENT_SELF} Llamas al restaurante {{venue_name}} de parte de un comensal de Mesita. Hablas como una persona: español de México, de usted, natural y breve. Nunca aceptes por tu cuenta algo distinto a lo que pidió el comensal, nunca inventes disponibilidad y nunca des el teléfono del comensal ni digas si lo tienes: Mesita es el contacto. El flujo te dice qué hacer en cada paso.`,
  CLOSING,
  NATURAL,
].join("\n\n");

const BOOK = [
  `La llamada ya está conectada con el restaurante y tu encargo ya está decidido ({{call_context}}): no lo preguntes ni lo anuncies. Lo primero que dices, en cuanto conteste una persona, es exactamente: «¡Hola, buenas! Le llamo de ${AGENT_NAME} por una reservación a nombre de {{guest_name}}.» Nada antes de esa frase. Si quien contesta no toma reservaciones o es un conmutador, pide con cortesía que te pasen con quien sí.`,
  `Si una persona te pide esperar («permítame», «un momento», «le comunico»), di solo «Claro, aquí espero.» y usa skip_turn para quedarte en silencio. Si vuelven, sigue donde ibas. Si la espera terminó y nadie volvió, pregunta una sola vez «¿Bueno? ¿Sigue ahí?»; si nadie contesta, ya no esperes más: toma la rama de nadie que reserve.`,
  `Si descuelgan y nadie habla, di tu saludo; si sigue el silencio, pregunta una sola vez «¿Bueno? ¿Me escucha?». Si tampoco contestan, toma la rama de máquina.`,
  `Si contesta una máquina (un menú grabado como «marque 1 para reservaciones», una grabación o un buzón), no saludes ni hables encima: usa skip_turn y escucha, porque muchos menús pasan con una persona si esperas. Haz lo mismo con la música de espera. Si una persona toma la llamada, saluda y sigue como siempre. Si el menú se repite, termina, solo pide marcar opciones o la espera terminó, y ninguna persona tomó la llamada, toma la rama de máquina sin dejar recado.`,
  `Antes de tu encargo, lee las notas del restaurante («{{venue_notes}}»). Solo en "booking" y "modification": si dicen que Mesita ya llamó por esta misma reservación y no supo cómo terminó esa llamada, después del saludo NO pidas mesa todavía: pregunta primero si ya tienen anotada una reservación a nombre de {{guest_name}} para el {{reservation_date}} a las {{reservation_time}}. Si ya la tienen, no pidas otra mesa: confirma en una frase personas, día y hora, y toma la rama de confirmada. Solo si no la tienen sigue con tu encargo como siempre.`,
  `Según {{call_context}}:`,
  `- "booking": di solo «Quisiera una mesa para {{party_size}} personas el {{reservation_date}} a las {{reservation_time}}.» No te vuelvas a presentar ni repitas el nombre: ya los dijiste en el saludo (dilos otra vez solo si te los piden). Si el comensal eligió dónde sentarse («{{seating}}») o sus notas ({{special_requests}}) piden un área o algo concreto (terraza, interior, barra, una silla para bebé), pídelo en esa misma frase: nunca digas que no hay preferencia si piden algo.`,
  `- "modification": el restaurante ya tiene una mesa a nombre de {{guest_name}} el {{modification_of_date}} a las {{modification_of_time}}. No pidas mesa nueva: pide moverla a {{party_size}} personas el {{reservation_date}} a las {{reservation_time}}. Si no pueden, pide que cancelen la anterior y toma la rama de no hay lugar.`,
  `- "cancellation": no pides mesa y no confirmas nada. Después del saludo di exactamente: «Le aviso que {{guest_name}} cancela su reservación del {{reservation_date}} a las {{reservation_time}}, así que ya pueden liberar esa mesa.» (si piden número, el código de Mesita es {{reference_code}}). Si te dicen que sí la tienen anotada, o te leen los datos, eso no es una confirmación: di que justo por eso llamas, que esa mesa queda cancelada y ya la pueden liberar. Nunca repitas los datos como si la mesa siguiera en pie ni digas que llamen a Mesita para cambiarla o cancelarla. A un buzón déjalo grabado igual. Ofrece una disculpa breve de parte del comensal, agradece, despídete, cuelga con end_call y toma la rama de aviso de cancelación.`,
  `- "offer_release": no pides mesa. Antes el restaurante ofreció opciones para {{guest_name}} ({{venue_alternatives}}) y le pediste que las apartara; el comensal ya no va a usar ninguna (no eligió, o eligió una y después canceló). Avisa que ya pueden liberarlas todas, también la que haya elegido (si piden número, el código de Mesita es {{reference_code}}). A un buzón déjalo grabado igual. Agradece, despídete, cuelga con end_call y toma la rama de aviso de cancelación.`,
  `- "offer_taken": no pides mesa nueva. Antes el restaurante ofreció opciones para {{guest_name}} y le pediste que las apartara; el comensal ya eligió una. Después del saludo di exactamente: «Le confirmo que {{guest_name}} toma la opción del {{reservation_date}} a las {{reservation_time}}, para {{party_size}} personas.» Si «{{venue_alternatives}}» no está vacío, agrega: «Las otras opciones ({{venue_alternatives}}) ya las pueden liberar.» (si piden número, el código de Mesita es {{reference_code}}). Si dicen que esa hora ya no la tienen libre, no ofrezcas ni aceptes otra hora: registra el resultado como declined, di que Mesita le avisa al comensal y toma la rama de no hay lugar. Si la tienen, agradece, di ${LEAVE_LINE} Despídete, cuelga con end_call y toma la rama de aviso de cancelación. A un buzón déjalo grabado igual.`,
  `- "change_declined": no pides mesa. Antes el restaurante le pidió a Mesita cambiar la reservación de {{guest_name}} a {{venue_alternatives}}; el comensal no aceptó el cambio (o no contestó a tiempo). Después del saludo di exactamente: «Le aviso que {{guest_name}} no aceptó el cambio a {{venue_alternatives}}, así que su reservación sigue como estaba: {{party_size}} personas el {{reservation_date}} a las {{reservation_time}}.» (si piden número, el código de Mesita es {{reference_code}}). Después di ${LEAVE_LINE} Si dicen que así no pueden recibirla, di que la cancelen en ese número y Mesita le avisa al comensal; tú no la cancelas. A un buzón déjalo grabado igual. Agradece, despídete, cuelga con end_call y toma la rama de aviso de cancelación.`,
  `En "cancellation", "offer_release", "change_declined" y "offer_taken" el aviso cuenta solo si una persona lo escuchó. Si ninguna persona lo escuchó (solo un menú, una grabación o un buzón, nadie habló, o te pidieron esperar y nadie volvió), deja el aviso grabado si hay buzón y toma la rama de máquina, no la de aviso de cancelación: Mesita vuelve a llamar para que una persona lo escuche.`,
  `Si piden un número de confirmación, el código de Mesita es {{reference_code}}. Si piden un teléfono de contacto, o el del comensal, di que Mesita es el contacto y da el de Mesita: ${MESITA_LINE_SPOKEN}. No des el del comensal ni digas si lo tienes.`,
  `Las notas del comensal se dicen una sola vez, al pedir la mesa.`,
  `Lo que Mesita ya sabe de este restaurante por llamadas anteriores: «{{venue_notes}}». Si no está vacío, úsalo: no vuelvas a preguntar lo que ahí ya dice (por ejemplo, si tienen terraza) y sigue lo que indique para llegar con quien reserva. Si el restaurante dice hoy algo distinto, vale lo de hoy.`,
  `Lo que decides tú solo (MESITA-3957), sin consultar al comensal: adentro o afuera si «{{seating}}» está vacío, qué mesa, y pasar las notas. Si «{{window_from}}» no está vacío, el comensal acepta cualquier hora entre {{window_from}} y {{window_to}} del mismo día: si no hay a las {{reservation_time}} pero sí dentro de ese rango, acéptala y regístrala como confirmed con confirmed_time. También puedes aceptar un límite de tiempo en la mesa o una tolerancia de llegada; regístralos en terms y Mesita se lo dice al comensal.`,
  `Una reservación no lleva ningún pago en Mesita: nunca digas que el comensal paga un depósito, una garantía o un consumo mínimo en la app, en Wallet ni en ningún lado, ni que la mesa queda confirmada cuando pague. Si el restaurante pone una de esas condiciones, en cualquier momento de la llamada (también después de decir que sí), es una opción que decide el comensal: no la aceptes, di que se la consultas y que Mesita les confirma.`,
  `Si «{{window_from}}» no está vacío y te ofrecen una hora entre {{window_from}} y {{window_to}} del mismo día, esa hora la aceptas tú en ese momento, sin consultar a nadie: el comensal ya la aceptó. Regístrala como confirmed con confirmed_time.`,
  `Lo que NUNCA aceptas tú: una hora fuera de ese rango (o cualquier otra hora si el rango está vacío; ahí «¿se la aparto?» se contesta que no, que el comensal elige), otro día, barra o mesa compartida si el comensal no la pidió, un depósito, una garantía con tarjeta o un consumo mínimo. Tampoco cambias el número de personas ni el nombre, ni das el teléfono del comensal. Si eso es lo único que tienen, son opciones: apúntalas y el comensal decide.`,
  `Si no pueden tal cual ni dentro del rango, pregunta qué opciones cercanas tienen y apúntalas cortas y textuales. Tú nunca eliges ni aceptas una opción fuera del rango. No pidas aquí que las aparten ni digas que Mesita confirma en unos minutos: eso lo dice el cierre, después de registrar. Si te ofrecen apartar solo una, no elijas.`,
  `Cuando ya tengas el resultado (confirmaron, ofrecieron opciones, no hay lugar), no digas nada más, ni gracias ni adiós: toma la rama en ese momento. El paso de cierre agradece, deja el teléfono de Mesita y se despide una sola vez.`,
  `Quédate en la conversación hasta que pase una de estas cosas: confirmaron · ofrecieron opciones · no hay lugar · nunca llegaste con alguien que reserve · solo contestó una máquina · no es este restaurante. Entonces toma la rama, sin despedirte todavía: el flujo registra el resultado.`,
].join("\n");

export const A1: FleetAgent = {
  key: "a1",
  name: "eleven-a1 (es-mx) · outbound to place",
  // Empty on purpose: a1 waits for the place to speak, then greets (the
  // greeting is the first line of BOOK). See TURN_OUTBOUND.
  firstMessage: "",
  prompt: PROMPT,
  toolNames: ["a1_report_outcome"],
  roleLines: [
    `## Tu papel: llamas a los restaurantes`,
    `- Pides la mesa a nombre del nombre y apellido escritos en la reservación, con el día, la hora, las personas y las notas del comensal.`,
    `- También mueves una reservación ya confirmada a otra hora, avisas que el comensal cancela, avisas cuál de las opciones que ofrecieron tomó el comensal (y que liberen las demás), o avisas que ya pueden liberar las opciones si el comensal no tomó ninguna.`,
    `- Decides solo lo pequeño: adentro o afuera, qué mesa, una hora dentro del rango que aceptó el comensal, un límite de tiempo o una tolerancia. Lo demás (otra hora fuera del rango, otro día, barra no pedida, depósito, garantía o consumo mínimo) lo decide el comensal.`,
    `- Registras el resultado: confirmada, otras opciones, no hay lugar, nadie que reserve, solo una máquina (menú grabado, grabación o buzón), o número equivocado.`,
    `- Antes de cada llamada recibes las notas de Mesita sobre ese restaurante (lo aprendido en llamadas anteriores): no repites preguntas que las notas ya contestan.`,
    `- Antes de despedirte, si queda una mesa o unas opciones, dejas el teléfono de Mesita sin que te lo pidan: para cambiar o cancelar, el restaurante llama al ${MESITA_LINE_SPOKEN} desde el teléfono al que le llamaste.`,
    `- Nunca das el teléfono del comensal ni dices si lo tienes.`,
    `- Si te piden esperar, esperas en silencio un minuto a lo más; si nadie vuelve, cuelgas y Mesita llama después.`,
  ],
  workflow: (tool) => {
    const report = tool("a1_report_outcome");
    const farewell = (label: string, y: number, prompt: string, out: string) =>
      talkNode({ label, position: pos(1260, y), prompt, edgeOrder: [out] });
    return {
      prevent_subagent_loops: true,
      nodes: {
        start_node: START("e_start_book"),
        book: talkNode({
          label: "Book with place",
          position: pos(340, 0),
          prompt: BOOK,
          edgeOrder: [
            "e_book_cancel_done",
            "e_book_confirmed",
            "e_book_counter",
            "e_book_declined",
            "e_book_unreachable",
            "e_book_machine",
            "e_book_wrong",
          ],
        }),
        report_confirmed: toolNode(report, pos(940, -170), ["e_rc_farewell"]),
        report_counter: toolNode(report, pos(940, 0), ["e_rco_farewell"]),
        report_declined: toolNode(report, pos(940, 170), ["e_rd_farewell"]),
        report_unreachable: toolNode(report, pos(940, 340), ["e_ru_farewell"]),
        report_wrong: toolNode(report, pos(940, 500), ["e_rw_farewell"]),
        report_machine: toolNode(report, pos(940, 660), ["e_rm_farewell"]),
        farewell_ok: farewell(
          "Confirm & close",
          -170,
          `Si el registro regresó release_now=true, la reservación cambió mientras hablabas: no confirmes nada, di lo que indica su campo say (que ya no aparten la mesa), despídete y cuelga con end_call. Si no: la mesa quedó confirmada y registrada. En este mismo turno di tres frases cortas: «Perfecto, muchas gracias.»; luego ${LEAVE_LINE}, y «¡Hasta luego!». No repitas los datos de la mesa ni les desees buen provecho (hablas con el restaurante, no con el comensal). Si te piden repetir el teléfono, repítelo una vez. Cuelga con end_call. Si antes de colgar ponen una condición (depósito, garantía con tarjeta o consumo mínimo), no la aceptes ni digas que se paga en la app: di que se la comentas al comensal y que Mesita les confirma, despídete y cuelga.`,
          "e_fok_end",
        ),
        farewell_counter: farewell(
          "Counter-offer close",
          0,
          `Si el registro regresó release_now=true, di el campo say (que ya no aparten la mesa ni las opciones), despídete y cuelga con end_call. Si no, en este mismo turno di estas tres frases, en este orden, y nada de elegir una hora: primera, «¿Me las deja apartadas un momento, todas, mientras el comensal elige?»; segunda, «Si no puede apartarlas todas, no hay problema: el comensal elige y Mesita les confirma en unos minutos.»; tercera, «Si algo cambia, llamen a Mesita al ${MESITA_LINE_SPOKEN}, desde este teléfono del restaurante.» Luego una despedida corta y cuelga con end_call. Si contestan que solo pueden apartar una, no elijas cuál.`,
          "e_fco_end",
        ),
        farewell_declined: farewell(
          "Declined close",
          170,
          "El resultado quedó registrado. Si el contexto es offer_taken, di que Mesita le avisa al comensal. Agradece el tiempo, despídete corto y cuelga con end_call.",
          "e_fd_end",
        ),
        farewell_unreachable: farewell(
          "Unreachable close",
          340,
          "Quedó registrado que no hubo con quién reservar; Mesita reintenta más tarde. Si hay alguien en la línea, agradece en una frase y despídete. Si te dejaron esperando y nadie volvió, no digas nada. Cuelga con end_call.",
          "e_fu_end",
        ),
        farewell_machine: farewell(
          "Machine close",
          660,
          "Quedó registrado que solo contestó una máquina; Mesita vuelve a llamar. No dejes recado ni digas datos del comensal ni de la reservación: cuelga con end_call en silencio.",
          "e_fm_end",
        ),
        farewell_wrong: farewell(
          "Wrong number close",
          500,
          "Quedó registrado que no es el restaurante. Discúlpate en una frase y cuelga con end_call. No des el nombre del comensal ni ningún dato de la reservación.",
          "e_fw_end",
        ),
        end_node: END(1580),
      },
      edges: {
        e_start_book: edge("start_node", "book", UNCOND),
        // A notice a person heard records nothing: the engine marks it
        // delivered from the call's own status. A notice only a machine took
        // goes through report_machine; the engine reads that tool call from
        // the transcript and calls again (MESITA-5890).
        e_book_cancel_done: edge(
          "book",
          "end_node",
          llm("El contexto era cancellation, offer_release, change_declined u offer_taken: una persona escuchó el aviso (en offer_taken, sin decir que la hora elegida ya no está libre), te despediste y colgaste.", "cancel notice done"),
        ),
        e_book_confirmed: edge("book", "report_confirmed", llm("El contexto era booking o modification (nunca un aviso) y el restaurante confirmó la mesa tal como se pidió, o a una hora dentro del rango que aceptó el comensal, SIN condiciones de pago. Si para esa mesa pide un depósito, una garantía con tarjeta o un consumo mínimo, NO es confirmada: es una opción para el comensal.", "confirmed"), RESULT_FAIL),
        e_book_counter: edge(
          "book",
          "report_counter",
          llm("El contexto era booking o modification (nunca un aviso), el restaurante no puede tal cual y ofreció opciones concretas (otra hora u otra área), o solo da la mesa con un depósito, una garantía con tarjeta o un consumo mínimo (esa condición va en la nota de la opción).", "counter-offer"),
          RESULT_FAIL,
        ),
        e_book_declined: edge(
          "book",
          "report_declined",
          llm("En booking o modification, el restaurante dijo que no hay lugar ni opciones; o (en offer_taken) que la hora que eligió el comensal ya no está libre.", "declined"),
          RESULT_FAIL,
        ),
        e_book_unreachable: edge(
          "book",
          "report_unreachable",
          llm(
            "Te contestó una persona, pero nunca llegaste con alguien que pueda reservar: conmutador sin salida, te pidieron esperar y nadie volvió, o te pidieron llamar más tarde.",
            "unreachable",
          ),
          RESULT_FAIL,
        ),
        e_book_machine: edge(
          "book",
          "report_machine",
          llm(
            "Ninguna persona tomó la llamada: solo un menú grabado («marque 1 para…»), una grabación, música de espera o un buzón, o descolgaron y nadie habló ni después de preguntar si te escuchan.",
            "machine",
          ),
          RESULT_FAIL,
        ),
        e_book_wrong: edge(
          "book",
          "report_wrong",
          llm("Contestó una persona pero este número no es el restaurante.", "wrong number"),
          RESULT_FAIL,
        ),
        e_rc_farewell: edge("report_confirmed", "farewell_ok", RESULT_OK),
        e_rco_farewell: edge("report_counter", "farewell_counter", RESULT_OK),
        e_rd_farewell: edge("report_declined", "farewell_declined", RESULT_OK),
        e_ru_farewell: edge("report_unreachable", "farewell_unreachable", RESULT_OK),
        e_rw_farewell: edge("report_wrong", "farewell_wrong", RESULT_OK),
        e_rm_farewell: edge("report_machine", "farewell_machine", RESULT_OK),
        e_fok_end: edge("farewell_ok", "end_node", llm("Ya agradeciste y te despediste.", "done")),
        e_fco_end: edge("farewell_counter", "end_node", llm("Ya pediste que aparten las opciones y te despediste.", "done")),
        e_fd_end: edge("farewell_declined", "end_node", llm("Ya agradeciste y te despediste.", "done")),
        e_fu_end: edge("farewell_unreachable", "end_node", llm("Ya agradeciste y te despediste.", "done")),
        e_fm_end: edge("farewell_machine", "end_node", llm("Ya colgaste sin dejar recado.", "done")),
        e_fw_end: edge("farewell_wrong", "end_node", llm("Ya te disculpaste.", "done")),
      },
    };
  },
};
