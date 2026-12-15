// The eleven webhook tools the three agents call, on nine Edge Functions
// (agent-booker-*, agent-confirmer-*, agent-caller-identify for three tools,
// agent-guest-*, agent-place-*, plus the shared agent-reservation-get). Every tool is a plain HTTPS webhook: the anon
// key passes the gateway, x-agent-secret is the app lock.
//
// Identity and keys are BOUND to dynamic variables so the LLM never types
// them: caller_phone ← system__caller_id on inbound calls; reference_code and
// run_id ← the outbound call's variables. On inbound calls the agent takes a
// reservation's reference_code from what the tools returned — nobody on the
// line has to say a code.

export const TOOL_NAMES = [
  "a1_report_outcome",
  "a2_confirm_reservation",
  "a2_cancel_reservation",
  "inbound_call_take",
  "inbound_identify_place",
  "inbound_identify_guest",
  "a3_cancel_reservation",
  "a4_find_reservation",
  "a4_cancel_reservation",
  "a4_change_reservation",
  "get_reservation",
] as const;
export type ToolName = typeof TOOL_NAMES[number];

/** Resolves a tool name to its live workspace id (throws when missing). */
export type ToolId = (name: ToolName) => string;

type Prop = Record<string, unknown>;

function body(description: string, required: string[], properties: Record<string, Prop>) {
  return { type: "object", description, required, properties };
}

// A bound property sets ONLY dynamic_variable (exclusive with description /
// constant_value — the API 422s otherwise; learned live 2026-07-27).
const CALLER_PHONE: Prop = { type: "string", dynamic_variable: "system__caller_id" };
const REFERENCE_CODE_BOUND: Prop = { type: "string", dynamic_variable: "reference_code" };
// Generation token on every OUTBOUND call: the EFs ignore writes from a call
// whose run was replaced mid-call (a reschedule or cancel in the app).
const RUN_ID: Prop = { type: "string", dynamic_variable: "run_id" };
const REFERENCE_CODE_FROM_RESULTS: Prop = {
  type: "string",
  description:
    "El código de 8 dígitos de esa reservación, tomado de las reservaciones que regresó la verificación o la búsqueda. No se lo pidas a quien llama.",
};
const REASON: Prop = { type: "string", description: "Motivo breve, en sus palabras." };

type ToolSpec = { name: ToolName; description: string; ef: string; schema: Record<string, unknown> };

const SPECS: ToolSpec[] = [
  {
    name: "a1_report_outcome",
    ef: "agent-booker-outcome-report",
    description:
      "Registra el resultado de esta llamada con el restaurante, una sola vez, antes de despedirte. declined: el restaurante te dijo que no hay lugar. unreachable: te contestó una persona pero nunca llegaste con alguien que pueda reservar (conmutador sin salida, «llame más tarde»); Mesita reintenta. machine: solo contestó una máquina (un menú grabado como «marque 1 para…», una grabación o un buzón) y ninguna persona tomó la llamada; Mesita lo cuenta como que no contestaron y reintenta. wrong_number: contestaron y no es este restaurante. En un aviso (cancelación, liberar opciones o cambio no aceptado) solo registras machine, cuando ninguna persona escuchó el aviso.",
    schema: body("Resultado de la llamada con el restaurante.", ["reference_code", "verdict"], {
      reference_code: REFERENCE_CODE_BOUND,
      run_id: RUN_ID,
      call_context: { type: "string", dynamic_variable: "call_context" },
      verdict: {
        type: "string",
        description:
          "confirmed (aceptaron tal cual o a una hora dentro del rango) · counter_offer (ofrecieron otras opciones) · declined (no hay lugar) · unreachable (una persona, pero nadie que reserve) · machine (solo un menú grabado, una grabación o un buzón; ninguna persona) · wrong_number (no es este restaurante).",
        enum: ["confirmed", "counter_offer", "declined", "unreachable", "machine", "wrong_number"],
      },
      // Structured, not prose: the guest's later pick is compared against
      // these, so taking an offered option confirms without a second call.
      alternatives: {
        type: "array",
        description:
          "Solo con counter_offer: cada opción que ofreció el restaurante, por separado (máx. 5). «A las 9:30 en la terraza» es time 21:30 y note «en la terraza».",
        items: {
          type: "object",
          description: "Una opción concreta que ofreció el restaurante.",
          required: ["time"],
          properties: {
            time: { type: "string", description: "Hora en 24 horas HH:mm (las 9:30 de la noche es 21:30)." },
            date: { type: "string", description: "Solo si es para otro día: AAAA-MM-DD." },
            note: { type: "string", description: "Lo demás de esa opción, corto y textual: «en la terraza», «solo barra»." },
          },
        },
      },
      note: { type: "string", description: "Nota breve opcional sobre la llamada." },
      confirmed_time: {
        type: "string",
        description:
          "Solo con confirmed y si confirmaron otra hora dentro del rango que aceptó el comensal: la hora en 24 horas HH:mm. Vacío si confirmaron la hora pedida.",
      },
      terms: {
        type: "string",
        description:
          "Solo con confirmed: condiciones que aceptaste, cortas («la mesa es por 2 horas», «tolerancia de 15 minutos»). Vacío si no hubo.",
      },
    }),
  },
  {
    name: "a2_confirm_reservation",
    ef: "agent-confirmer-reservation-confirm",
    description:
      "Registra la respuesta del comensal. Sin cambios: acepta tal cual. Con new_date y/o new_time: eligió una opción del restaurante o propuso otra fecha u hora. Si regresa confirmed_on_the_spot=true la mesa ya quedó confirmada; si regresa parked=true, Mesita le confirma por la app.",
    schema: body("Confirmación o cambio pedido por el comensal.", ["reference_code"], {
      reference_code: REFERENCE_CODE_BOUND,
      run_id: RUN_ID,
      new_date: { type: "string", description: "Solo si cambia la fecha: AAAA-MM-DD." },
      new_time: { type: "string", description: "Solo si cambia la hora: HH:mm de 24 horas." },
      note: { type: "string", description: "Nota breve opcional." },
    }),
  },
  {
    name: "a2_cancel_reservation",
    ef: "agent-confirmer-reservation-cancel",
    description: "Cancela la reservación porque el comensal ya no la quiere. Si no se puede cancelar (la reservación ya terminó o su hora ya pasó) falla con code final o passed y say: la frase que dices tal cual.",
    schema: body("Cancelación pedida por el comensal.", ["reference_code"], {
      reference_code: REFERENCE_CODE_BOUND,
      run_id: RUN_ID,
      reason: REASON,
    }),
  },
  // a3's very first step (MESITA-6305): one slot of the caller's daily cap.
  // The result routes: success on to identify_place, failure to the capped
  // step (one line, then hang up). Same Edge Function, expect "call".
  {
    name: "inbound_call_take",
    ef: "agent-caller-identify",
    description:
      "Primer paso de toda llamada entrante: cuenta la llamada en el límite diario del número que llama. Si el número ya llegó al límite de hoy, falla y regresa say: la frase que dices tal cual antes de colgar. No pidas ningún dato antes.",
    schema: body("Contar la llamada en el límite diario del número que llama.", ["caller_phone", "expect"], {
      caller_phone: CALLER_PHONE,
      expect: { type: "string", constant_value: "call" },
    }),
  },
  // One Edge Function, two tools: each sends a constant `expect`, so the
  // tool RESULT (not the LLM) routes a place to the place lanes and a guest to
  // the guest lanes (MESITA-4022). The workflow calls place first, then guest.
  {
    name: "inbound_identify_place",
    ef: "agent-caller-identify",
    description:
      "Primer paso de toda llamada entrante: reconoce si el número desde el que llaman es de un lugar en Mesita. Regresa el lugar, sus notas y sus reservaciones próximas (y, si el número también es de un comensal, sus datos). Si no es de un lugar, falla. No pidas ningún dato antes.",
    schema: body("Reconocer un lugar por el número que llama.", ["caller_phone", "expect"], {
      caller_phone: CALLER_PHONE,
      expect: { type: "string", constant_value: "place" },
    }),
  },
  {
    name: "inbound_identify_guest",
    ef: "agent-caller-identify",
    description:
      "Reconoce si el número desde el que llaman es de un comensal en Mesita. Regresa su nombre y sus reservaciones. Si el número no es de nadie, falla. No pidas ningún dato antes.",
    schema: body("Reconocer un comensal por el número que llama.", ["caller_phone", "expect"], {
      caller_phone: CALLER_PHONE,
      expect: { type: "string", constant_value: "guest" },
    }),
  },
  {
    name: "a3_cancel_reservation",
    ef: "agent-guest-reservation-cancel",
    description:
      "Cancela una reservación del comensal verificado. Ubícala por lugar y fecha en la conversación y toma su código de las reservaciones de la verificación; el comensal no tiene que decir ningún código. Si no se puede cancelar (la reservación ya terminó o su hora ya pasó) falla con code final o passed y say: la frase que dices tal cual.",
    schema: body("Cancelación de una reservación propia.", ["caller_phone", "reference_code"], {
      caller_phone: CALLER_PHONE,
      reference_code: REFERENCE_CODE_FROM_RESULTS,
      reason: REASON,
    }),
  },

  {
    name: "a4_find_reservation",
    ef: "agent-place-reservation-find",
    description:
      "Busca una reservación del lugar verificado con lo que digan: el nombre al que está (aunque se haya oído mal), el día, la hora y/o las personas — pasa todo lo que tengas, aunque sea un solo dato. Si dictan un código de 8 dígitos, pásalo. Solo encuentra reservaciones de este lugar. Regresa las más parecidas, la mejor primero, con su código para usarlo en otras herramientas.",
    schema: body("Búsqueda tolerante dentro del lugar del llamante.", ["caller_phone"], {
      caller_phone: CALLER_PHONE,
      guest_name: {
        type: "string",
        description: "El nombre al que está la reservación, tal como lo dijeron (nombre y/o apellido).",
      },
      date: {
        type: "string",
        description: "El día tal como lo dijeron: «hoy», «mañana», «pasado mañana», el día de la semana («viernes»), «el 21», «21 de noviembre», 21/11 o AAAA-MM-DD.",
      },
      time: {
        type: "string",
        description: "La hora tal como la dijeron: «a las ocho», «ocho y media de la noche», «8:30 pm» o 20:30.",
      },
      party_size: { type: "integer", description: "Cuántas personas dijeron." },
      reference_code: {
        type: "string",
        description: "Solo si dictaron un código de Mesita: sus 8 dígitos (ej. 48291057).",
      },
    }),
  },
  {
    name: "a4_cancel_reservation",
    ef: "agent-place-reservation-cancel",
    description:
      "Cancela una reservación del lugar verificado porque ya no pueden recibirla. Toma su código de las reservaciones que regresó la verificación o la búsqueda; el lugar no tiene que decir ningún código. Mesita le avisa al comensal. Si no se puede cancelar (la reservación ya terminó o su hora ya pasó) falla con code final o passed y say: la frase que dices tal cual.",
    schema: body("Cancelación desde el lugar.", ["caller_phone", "reference_code"], {
      caller_phone: CALLER_PHONE,
      reference_code: REFERENCE_CODE_FROM_RESULTS,
      reason: { type: "string", description: "Motivo breve del lugar." },
    }),
  },
  {
    name: "a4_change_reservation",
    ef: "agent-place-reservation-change",
    description:
      "Le propone al comensal un cambio que pide el lugar verificado en una de sus reservaciones confirmadas: otra hora (y, si la dicen, otro día) y/o otro número de personas. No cambia nada todavía: el comensal acepta o rechaza en la app; si no acepta, la reservación sigue como estaba y Mesita le avisa al lugar. Toma el código de las reservaciones que regresó la búsqueda.",
    schema: body("Cambio que pide el lugar.", ["caller_phone", "reference_code"], {
      caller_phone: CALLER_PHONE,
      reference_code: REFERENCE_CODE_FROM_RESULTS,
      new_time: {
        type: "string",
        description: "La nueva hora en formato HH:mm de 24 horas, en la hora del lugar («las nueve de la noche» = 21:00). Vacío si la hora no cambia.",
      },
      new_date: {
        type: "string",
        description: "El nuevo día en formato YYYY-MM-DD, solo si cambia el día. Vacío si es el mismo día de la reservación.",
      },
      new_party_size: {
        type: "integer",
        description: "El nuevo número de personas (1 a 10), solo si cambia. Omítelo si no cambia.",
      },
      reason: { type: "string", description: "Motivo breve del lugar, en sus palabras." },
    }),
  },
  {
    name: "get_reservation",
    ef: "agent-reservation-get",
    description:
      "Busca una reservación solo por su código de 8 dígitos, dictado por quien llama. Nunca por nombre: un nombre no prueba que la reservación sea de quien llama. Si el número de quien llama es el de la reservación, regresa lugar, fecha, hora, personas, estado y a nombre de quién; a cualquier otro solo le regresa lugar, fecha y estado. No regresa teléfonos.",
    schema: body("El código de 8 dígitos que dictaron.", ["caller_phone", "reference_code"], {
      caller_phone: CALLER_PHONE,
      reference_code: { type: "string", description: "Código de 8 dígitos que dictaron (ej. 48291057)." },
    }),
  },
];

/** The workspace tool configs, ready for the ElevenLabs tools API. */
export function toolConfigs(
  supabaseUrl: string,
  anonKey: string,
  toolSecret: string | { secret_id: string },
): Array<{ name: ToolName; config: Record<string, unknown> }> {
  return SPECS.map((s) => ({
    name: s.name,
    config: {
      type: "webhook",
      name: s.name,
      description: s.description,
      response_timeout_secs: 15,
      // The person on the phone can always cut in (Pato: "i cannot
      // interrupt him, it just continues talking"). Said out loud because a
      // tool left on the older disable_interruptions would otherwise survive
      // every sync.
      interruption_mode: "allow",
      api_schema: {
        url: `${supabaseUrl}/functions/v1/${s.ef}`,
        method: "POST",
        request_headers: {
          Authorization: `Bearer ${anonKey}`,
          "x-agent-secret": toolSecret,
          "Content-Type": "application/json",
        },
        request_body_schema: s.schema,
      },
    },
  }));
}
