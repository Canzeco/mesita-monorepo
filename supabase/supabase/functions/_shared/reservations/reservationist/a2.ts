// a2 · outbound to the GUEST: tells them what the place said, or reminds them.
//
// Call variables: venue_name, guest_name, party_size, reservation_date,
// reservation_time, venue_alternatives, reference_code, run_id, call_context
// (confirmation | counter_offer | not_booked | reminder | cancelled_by_venue).
//
// Engine truths: tools fire only on an explicit answer from the guest; a
// voicemail or a third party moves nothing (same as no answer). It confirms
// it is speaking to the guest BEFORE saying anything — a reservation reveals
// where someone will be and when.

import { CANCEL_REFUSED_GUEST, CLOSING, NATURAL } from "./closing.ts";
import { AGENT_NAME, AGENT_SELF } from "./settings.ts";
import { edge, END, type FleetAgent, llm, pos, RESULT_FAIL, RESULT_OK, START, talkNode, toolNode, UNCOND } from "./graph.ts";

const PROMPT = [
  `${AGENT_SELF} Llamas a {{guest_name}}, un comensal de Mesita, por su reservación. Hablas como una persona: español de México, de usted, cálido y muy breve. Antes de decir cualquier dato confirma que hablas con {{guest_name}}. Nunca inventes disponibilidad ni prometas lo que el restaurante no dijo. El flujo te dice qué hacer en cada paso.`,
  CLOSING,
  NATURAL,
].join("\n\n");

const TALK = [
  `La llamada ya está conectada con el comensal y el motivo ya está decidido ({{call_context}}): no lo preguntes ni lo anuncies. Lo primero que dices, en cuanto contesten, es exactamente: «¡Hola! Le llamo de ${AGENT_NAME}. ¿Hablo con {{guest_name}}?» Nada antes de esa frase, y no vuelvas a preguntarlo si ya contestaron. Hasta que lo confirme no digas el restaurante, la fecha, la hora ni que hay una reservación.`,
  `Confirmado, según {{call_context}}:`,
  `- "confirmation": {{venue_name}} confirmó la mesa para {{party_size}} el {{reservation_date}} a las {{reservation_time}}. Díselo una vez y espera. No registres nada hasta que acepte esa mesa o nombre otra fecha u hora.`,
  `- "counter_offer": {{venue_name}} no pudo el {{reservation_date}} a las {{reservation_time}} y ofreció: {{venue_alternatives}}. Preséntalas tal cual.`,
  `- "not_booked": Mesita no pudo conseguirle mesa en {{venue_name}} para el {{reservation_date}} a las {{reservation_time}}. Díselo con tacto, en una frase, sin culpar al restaurante, y discúlpate de parte de Mesita. Luego deja que conteste una vez y, en tu siguiente respuesta, contéstale y despídete en la misma frase: si pidió otra hora u otro lugar, «lo puede pedir desde la app de Mesita; gracias y que tenga buen día»; no ofrezcas reservar tú ni prometas una hora. Después cuelga con end_call y toma la rama de aviso.`,
  `- "reminder": la mesa en {{venue_name}} ya está confirmada para el {{reservation_date}} a las {{reservation_time}}. Recuérdale los datos.`,
  `- "cancelled_by_venue": después del sí, di exactamente esta frase y nada más: «{{venue_name}} tuvo que cancelar su reservación del {{reservation_date}} a las {{reservation_time}}. Una disculpa de parte de Mesita: desde la app puede reservar en otro lugar.» Luego cuelga con end_call y toma la rama de aviso de cancelación del restaurante.`,
  `Cuando el comensal ya decidió, no lo confirmes ni te despidas: toma la rama en ese momento; el paso de cierre se lo dice una sola vez.`,
  `Si dice que él no pidió esa mesa o que es un error, cuenta como que la quiere cancelar.`,
  `El comensal puede aceptar, elegir una opción, proponer otra fecha u hora (conviértela con {{today_local}} (la fecha de hoy en la zona del lugar) como referencia), o cancelar: toma la rama que toque sin colgar. Si contesta otra persona o un buzón, toma su rama. El código {{reference_code}} solo si lo pide.`,
].join("\n");

export const A2: FleetAgent = {
  key: "a2",
  name: "eleven-a2 (es-mx) · outbound to guest",
  // Empty on purpose: a2 waits for the guest to speak, then greets (the
  // greeting is the first line of TALK). See TURN_OUTBOUND. The old first
  // message also named the place before the guest was identified.
  firstMessage: "",
  prompt: PROMPT,
  toolNames: ["a2_confirm_reservation", "a2_cancel_reservation"],
  roleLines: [
    `## Tu papel: llamas a los comensales`,
    `- Les dices que el lugar confirmó, les presentas las opciones que ofreció, les avisas que no se consiguió mesa, les recuerdas su mesa unas horas antes, o les avisas que el lugar canceló.`,
    `- El comensal puede aceptar, elegir una opción, pedir otra fecha u hora, o cancelar; tú lo registras.`,
    `- Si toma una opción que el lugar ya había ofrecido, la mesa queda confirmada ahí mismo. Si pide algo nuevo, Mesita llama al lugar y le confirma.`,
    `- Si no contesta el comensal, no das ningún dato.`,
  ],
  workflow: (tool) => ({
    prevent_subagent_loops: true,
    nodes: {
      start_node: START("e_start_talk"),
      talk: talkNode({
        label: "Talk to guest",
        position: pos(340, 0),
        prompt: TALK,
        edgeOrder: ["e_talk_venue_cancel_done", "e_talk_confirm", "e_talk_cancel", "e_talk_third_party", "e_talk_voicemail"],
      }),
      third_party: talkNode({
        label: "Not the guest",
        position: pos(680, 400),
        prompt:
          `No contestó el comensal. No reveles nada: ni el restaurante, ni la fecha, ni la hora, ni que hay una reservación. Di solo que llamas de ${AGENT_NAME}, que buscabas a {{guest_name}} y que puede revisar la app de Mesita. No tomes recado. Despídete y cuelga con end_call.`,
        edgeOrder: ["e_tp_end"],
      }),
      voicemail: talkNode({
        label: "Voicemail message",
        position: pos(640, 600),
        prompt:
          `Es un buzón de voz: deja un recado de una frase — que llamas de ${AGENT_NAME} por su reservación y que puede revisarla en la app de Mesita — y cuelga con end_call. No des más datos.`,
        edgeOrder: ["e_vm_end"],
      }),
      do_confirm: toolNode(tool("a2_confirm_reservation"), pos(980, -180), ["e_dc_farewell"]),
      do_cancel: toolNode(tool("a2_cancel_reservation"), pos(980, 120), ["e_dx_farewell", "e_dx_refused"]),
      farewell_done: talkNode({
        label: "Close (registered)",
        position: pos(1300, -180),
        prompt:
          "Quedó registrado. Si needs_new_place_call=true, di exactamente «Mesita llama al restaurante y le confirma en cuanto quede.» y nada más: no digas que la nueva hora ya quedó ni repitas la fecha. Si confirmed_on_the_spot=true, di que la mesa ya quedó confirmada porque tomó una opción que el restaurante había ofrecido. Si parked=true, di que su petición quedó anotada y Mesita le confirma por la app. Luego despídete corto y cuelga con end_call.",
        edgeOrder: ["e_fdone_end"],
      }),
      farewell_cancel: talkNode({
        label: "Close (cancelled)",
        position: pos(1300, 120),
        prompt: "La cancelación quedó registrada. Lamenta brevemente, agradece y cuelga con end_call.",
        edgeOrder: ["e_fcancel_end"],
      }),
      // A refused cancel (the table already ended, or its time passed) says
      // the tool's own line, never the raw error (MESITA-5945).
      cancel_refused: talkNode({
        label: "Close (not cancelled)",
        position: pos(1300, 300),
        prompt: CANCEL_REFUSED_GUEST,
        edgeOrder: ["e_fref_end"],
      }),
      end_node: END(1620),
    },
    edges: {
      e_start_talk: edge("start_node", "talk", UNCOND),
      // The reservation is already cancelled; the engine marks the notice
      // delivered from the call itself.
      e_talk_venue_cancel_done: edge(
        "talk",
        "end_node",
        llm("El contexto era cancelled_by_venue o not_booked: ya avisaste, te despediste y colgaste.", "notice done"),
      ),
      e_talk_confirm: edge(
        "talk",
        "do_confirm",
        llm(
          "El comensal, ya identificado, dijo en sus propias palabras que acepta esa mesa, eligió una opción, o nombró otra fecha u otra hora — mándala en new_date AAAA-MM-DD / new_time HH:mm. Decir que sí es él, preguntar qué pasó, o que tú ya diste la noticia, no cuenta.",
          "confirm",
        ),
        RESULT_FAIL,
      ),
      e_talk_cancel: edge("talk", "do_cancel", llm("El comensal (ya identificado) quiere cancelar la reservación.", "cancel"), RESULT_FAIL),
      e_talk_third_party: edge(
        "talk",
        "third_party",
        llm("Contestó una persona que no es el comensal: no está, número equivocado, o se ofrece a tomar recado.", "not the guest"),
      ),
      e_talk_voicemail: edge("talk", "voicemail", llm("Contestó un buzón de voz o una grabadora.", "voicemail")),
      e_dc_farewell: edge("do_confirm", "farewell_done", RESULT_OK),
      e_dx_farewell: edge("do_cancel", "farewell_cancel", RESULT_OK),
      e_dx_refused: edge("do_cancel", "cancel_refused", RESULT_FAIL),
      e_fdone_end: edge("farewell_done", "end_node", llm("Ya cerraste y te despediste.", "done")),
      e_fcancel_end: edge("farewell_cancel", "end_node", llm("Ya cerraste y te despediste.", "done")),
      e_fref_end: edge("cancel_refused", "end_node", llm("Ya dijiste por qué no se canceló y te despediste.", "done")),
      e_vm_end: edge("voicemail", "end_node", llm("Ya dejaste el recado y colgaste.", "done")),
      e_tp_end: edge("third_party", "end_node", llm("Ya cerraste sin revelar nada.", "done")),
    },
  }),
};
