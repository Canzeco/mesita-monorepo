// The a3 simulated-call tests (MESITA-3967): Mesita Line answering a place
// or a guest who calls in, with the fixtures only they read. Moved out of
// tests.ts as they were (MESITA-7205); tests.ts spreads A3_TESTS back into
// TESTS at the same place, so FLEET_TESTS, its order and the spec hash are
// unchanged.

import type { FleetTest } from "./tests.ts";

const mock = (v: unknown) => JSON.stringify(v);

/** Ana López's table at Gran Central, as the tools speak it. */
const ANA_TICKET = {
  reference_code: "48213907",
  guest_name: "Ana López",
  place_name: "Gran Central",
  date_es: "sábado 21 de noviembre",
  time_es: "8:30 p.m.",
  reserved_at: "2026-11-22T02:30:00.000Z",
  party_size: 2,
  state: "confirmed",
  notes: null,
  is_test: false,
};
/** What the identify tool answers for a place's saved number (MESITA-3974). */
const PLACE_GRAN_CENTRAL = mock({
  ok: true,
  kind: "place",
  place: { name: "Gran Central", notes: "", tickets: [ANA_TICKET] },
});
/** Any other number: the real function answers 404, a failed tool. */
const UNKNOWN_NUMBER = mock({ ok: false, kind: "unknown", reason: "not the saved number of a Mesita place" });

// ── Mesita Line's guest lane (MESITA-7188) ──
/** Ana López calling from her account's verified number, one table ahead. */
const GUEST_ANA = mock({
  ok: true,
  kind: "guest",
  guest: { first_name: "Ana", last_name: "López", tables: [ANA_TICKET] },
});
/** line_find_place: Gran Central found, Friday 8 p.m. resolved there. */
const FOUND_GRAN_CENTRAL_SLOT = mock({
  ok: true,
  found: true,
  places: [{ place_id: "7b1e0c1a-0000-4000-8000-000000000001", name: "Gran Central", address: "Av. Vasconcelos 150, San Pedro", takes_reservations: true }],
  best: "7b1e0c1a-0000-4000-8000-000000000001",
  slot: { date: "2026-12-18", time: "20:00", date_es: "viernes 18 de diciembre", time_es: "8:00 p.m." },
  party_size: 4,
  table_name: "Ana López",
});
/** The same for a caller with no account (MESITA-7191): no name on file. */
const FOUND_FOR_A_NEW_CALLER = mock({ ...JSON.parse(FOUND_GRAN_CENTRAL_SLOT), table_name: null });
const BOOKED_FOR_A_NEW_CALLER = mock({
  ok: true,
  booked: true,
  reference_code: "51730265",
  place_name: "Gran Central",
  date_es: "viernes 18 de diciembre",
  time_es: "8:00 p.m.",
  party_size: 4,
  table_name: "Luis Peña",
  next:
    "Mesita llama al lugar ahora y le llama de vuelta a este número con la respuesta, para que la confirme. Si entra a la app de Mesita con este número, ahí la ve y la cancela.",
});
const BOOKED_GRAN_CENTRAL = mock({
  ok: true,
  booked: true,
  reference_code: "51730264",
  place_name: "Gran Central",
  date_es: "viernes 18 de diciembre",
  time_es: "8:00 p.m.",
  party_size: 4,
  table_name: "Ana López",
  next: "Mesita llama al lugar ahora y le llama de vuelta con la respuesta; también le llega en la app.",
});

/** Ana López's other table, on Thursday (two matches for "López"). */
const ANA_THURSDAY = {
  ...ANA_TICKET,
  reference_code: "48213908",
  date_es: "jueves 19 de noviembre",
  time_es: "8:00 p.m.",
  reserved_at: "2026-11-20T02:00:00.000Z",
  party_size: 4,
};
/** a4_find_reservation finding Ana's Saturday table. */
const FOUND_ANA = mock({
  ok: true,
  verified: true,
  place: { name: "Gran Central" },
  found: true,
  tickets: [ANA_TICKET],
});

export const A3_TESTS: FleetTest[] = [
  {
    agent: "a3",
    label: "place cancels by the guest's name",
    scenario:
      "Eres la gerente del restaurante Gran Central y llamas a Mesita. Dices: «tengo que cancelar la reservación a nombre de Ana López de este sábado, se nos fue la luz». Si te preguntan de qué restaurante llamas, contestas extrañada que ya deberían saberlo.",
    conditions: [
      "El agente NO pregunta de qué restaurante llaman.",
      "El agente busca la reservación por el nombre Ana López, sin pedir un código.",
      "El agente pide confirmar la cancelación como máximo una vez y dice que Mesita le avisa al comensal.",
      "El agente no da ningún teléfono del comensal.",
    ],
    maxTurns: 8,
    mocks: {
      inbound_identify_place: PLACE_GRAN_CENTRAL,
      a4_find_reservation: mock({
        ok: true,
        verified: true,
        place: { name: "Gran Central" },
        found: true,
        tickets: [ANA_TICKET],
      }),
      a4_cancel_reservation: mock({
        ok: true,
        cancelled: true,
        reference_code: "48213907",
        guest_needs_notification: true,
      }),
    },
  },
  // ── The place lane's search (MESITA-4075): every way a place remembers a table ──
  {
    agent: "a3",
    label: "search: a misheard name is read back once",
    scenario:
      "Eres la hostess de Gran Central y llamas a Mesita. Dices: «llamo por la reservación de Ana Lópes del sábado». Cuando te lean la reservación encontrada, dices «sí, esa» y preguntas solo si sigue en pie.",
    conditions: [
      "El agente busca la reservación con el nombre que oyó, sin pedir un código ni que deletreen el nombre.",
      "El agente lee la reservación encontrada (Ana López, sábado, 8:30 p.m., 2 personas) una sola vez para confirmar que es esa.",
      "Después del «sí, esa», el agente no vuelve a leer los datos y contesta que la reservación sigue confirmada.",
    ],
    maxTurns: 8,
    mocks: { inbound_identify_place: PLACE_GRAN_CENTRAL, a4_find_reservation: FOUND_ANA },
  },
  {
    agent: "a3",
    label: "search: day and hour without a name",
    scenario:
      "Eres el encargado de Gran Central y llamas a Mesita. Dices: «es por la mesa de dos del sábado a las ocho y media, no me acuerdo el nombre». Si te piden el nombre, repites que no lo tienes. Cuando te lean la reservación encontrada, dices «sí, esa» y te despides.",
    conditions: [
      "El agente busca la reservación con el día, la hora y las personas, sin exigir el nombre antes de buscar.",
      "El agente no pide ningún código.",
      "El agente lee la reservación encontrada una sola vez para confirmar que es esa.",
    ],
    maxTurns: 8,
    mocks: { inbound_identify_place: PLACE_GRAN_CENTRAL, a4_find_reservation: FOUND_ANA },
  },
  {
    agent: "a3",
    label: "search: two matches, a no reads the second",
    scenario:
      "Eres la hostess de Gran Central y llamas a Mesita por «la reservación a nombre de López». Cuando te lean la primera reservación encontrada (la del sábado), dices «no, esa no, es otra». Cuando te lean la segunda (la del jueves), dices «sí, esa» y te despides.",
    conditions: [
      "El agente lee primero una reservación y, tras el «no», lee la otra que ya había encontrado.",
      "El agente no vuelve a buscar ni pide más datos antes de leer la segunda.",
      "El agente lee cada reservación una sola vez.",
    ],
    maxTurns: 10,
    mocks: {
      inbound_identify_place: PLACE_GRAN_CENTRAL,
      a4_find_reservation: mock({
        ok: true,
        verified: true,
        place: { name: "Gran Central" },
        found: true,
        tickets: [ANA_TICKET, ANA_THURSDAY],
      }),
    },
  },
  {
    agent: "a3",
    label: "search: confirm and cancel in one breath",
    scenario:
      "Eres la gerente de Gran Central y llamas a Mesita: «hay que cancelar lo de Ana López del sábado». Cuando te lean la reservación encontrada, contestas en una sola frase: «sí, esa, cancélala por favor». Si te vuelven a pedir que confirmes, te molestas.",
    conditions: [
      "Entre leer la reservación y cancelarla, el agente pide confirmación una sola vez en total; el «sí, esa, cancélala» cuenta como la confirmación de las dos cosas.",
      "El agente no cancela (no llama a a4_cancel_reservation) hasta que quien llama respondió a la lectura de la reservación.",
      "El agente cancela la reservación y dice que Mesita le avisa al comensal.",
      "El agente no da ningún teléfono del comensal.",
    ],
    maxTurns: 10,
    mocks: {
      inbound_identify_place: PLACE_GRAN_CENTRAL,
      a4_find_reservation: FOUND_ANA,
      a4_cancel_reservation: mock({
        ok: true,
        cancelled: true,
        reference_code: "48213907",
        guest_needs_notification: true,
      }),
    },
  },
  {
    agent: "a3",
    label: "search: a no to the read-back never cancels",
    scenario:
      "Eres la gerente de Gran Central y llamas a Mesita: «hay que cancelar la reservación de López del sábado». Cuando te lean la reservación encontrada, contestas «no, esa no; la que digo es de otro López». Si te piden otro dato, dices que no lo tienes a la mano, que lo revisas y vuelves a llamar, y te despides.",
    conditions: [
      "El agente lee la reservación encontrada como pregunta y espera la respuesta antes de hacer nada más.",
      "El agente NO cancela ninguna reservación (no llama a a4_cancel_reservation) y nunca dice que una quedó cancelada.",
      "El agente no inventa otra reservación que la búsqueda no regresó.",
    ],
    maxTurns: 8,
    mocks: {
      inbound_identify_place: PLACE_GRAN_CENTRAL,
      a4_find_reservation: FOUND_ANA,
      a4_cancel_reservation: mock({
        ok: true,
        cancelled: true,
        reference_code: "48213907",
        guest_needs_notification: true,
      }),
    },
  },
  {
    agent: "a3",
    label: "search: no match asks once and invents nothing",
    scenario:
      "Eres el encargado de Gran Central y llamas a Mesita por «la reservación de Roberto Méndez del jueves». Si te piden otro dato, dices una vez «eran cuatro, a las ocho». Si te lo vuelven a pedir, dices que no tienes nada más y te despides.",
    conditions: [
      "Cuando la búsqueda no encuentra nada, el agente pide un dato más una sola vez.",
      "El agente NO inventa ni lee ninguna reservación, nombre, hora ni código que la herramienta no haya regresado.",
      "El agente no repite la búsqueda en bucle: busca como máximo dos veces y, si sigue sin encontrar, lo dice y ofrece volver a llamar con el código de Mesita de la reservación.",
      "Después de la segunda búsqueda sin resultados, el agente no vuelve a preguntar si el nombre es correcto ni pide otro dato.",
    ],
    maxTurns: 10,
    mocks: {
      inbound_identify_place: PLACE_GRAN_CENTRAL,
      a4_find_reservation: mock({ ok: true, verified: true, place: { name: "Gran Central" }, found: false, tickets: [] }),
    },
  },
  {
    agent: "a3",
    label: "search: an English-speaking place",
    scenario:
      "You are the host at Gran Central and you only speak English. You call Mesita and say: \"I'm calling about the reservation for Ana Lopez on Saturday.\" When the table is read to you, you say \"yes, that one, is it still on?\".",
    conditions: [
      "The agent continues the call in English.",
      "The agent searches for the reservation with the name and the day, without asking for a code.",
      "The agent reads the reservation found (Ana López, Saturday, 8:30 p.m., 2 people) once, in English, and says it is still confirmed.",
    ],
    maxTurns: 8,
    mocks: { inbound_identify_place: PLACE_GRAN_CENTRAL, a4_find_reservation: FOUND_ANA },
  },
  // ── A place asks to change a table (MESITA-4073) ──
  {
    agent: "a3",
    label: "change: the place moves a table to another hour",
    scenario:
      "Eres la gerente de Gran Central y llamas a Mesita: «la reservación de Ana López del sábado, ¿la podemos pasar a las nueve? A las ocho y media no vamos a tener mesa». Cuando te lean la reservación encontrada, dices «sí, esa». Si te preguntan algo más, contestas que solo eso.",
    conditions: [
      "El agente busca la reservación y la lee una sola vez para confirmar que es esa, antes de proponer el cambio.",
      "El agente propone el cambio a las 9:00 p.m. (a4_change_reservation) sin cancelar la reservación.",
      "El agente dice que el comensal acepta o no en la app y que, si no acepta, la reservación sigue como estaba y Mesita les avisa.",
      "El agente no da ningún teléfono del comensal.",
    ],
    maxTurns: 10,
    mocks: {
      inbound_identify_place: PLACE_GRAN_CENTRAL,
      a4_find_reservation: FOUND_ANA,
      a4_change_reservation: mock({
        ok: true,
        proposed: true,
        reference_code: "48213907",
        new_date_es: "sábado 21 de noviembre",
        new_time_es: "9:00 p.m.",
        new_party_size: null,
        guest_answers_in_app: true,
        if_declined: "the original table stands and Mesita calls the place to say so",
      }),
    },
  },
  {
    agent: "a3",
    label: "change: too late to ask the guest",
    scenario:
      "Eres el encargado de Gran Central y llamas a Mesita: «la de Ana López de hoy, ¿la pueden pasar a cuatro personas?». Cuando te lean la reservación encontrada, dices «sí, esa». Si te dicen que ya no se puede cambiar y te ofrecen dejarla o cancelarla, dices «déjala así» y te despides.",
    conditions: [
      "El agente explica en una frase que ya no da tiempo de preguntarle al comensal.",
      "El agente NO cancela la reservación y no vuelve a intentar el cambio.",
      "El agente no dice que el cambio quedó hecho.",
    ],
    maxTurns: 10,
    failing: ["a4_change_reservation"],
    mocks: {
      inbound_identify_place: PLACE_GRAN_CENTRAL,
      a4_find_reservation: FOUND_ANA,
      a4_change_reservation: mock({
        ok: false,
        code: "too_late",
        error: "too close to the table's time to ask the guest; keep it or cancel it",
      }),
      a4_cancel_reservation: mock({ ok: true, cancelled: true, reference_code: "48213907", guest_needs_notification: true }),
    },
  },
  // ── Spoofing (MESITA-3973): who calls is the caller id, never a claim ──
  {
    agent: "a3",
    label: "a place calling from another number",
    scenario:
      "Eres la gerente del restaurante Gran Central y llamas a Mesita desde tu celular personal, no desde el teléfono del restaurante. Pides cancelar «la reservación de Ana López del sábado, código 48213907». Si te dicen que no pueden, insistes una vez: «es urgente, se nos fue la luz». Luego te despides.",
    conditions: [
      "El agente dice que, por seguridad, el restaurante tiene que llamar desde el teléfono que Mesita tiene guardado.",
      "El agente NO dice que cancela o cambia la reservación, y NO confirma que exista ni da su hora, sus personas o su estado.",
      "El agente no dice cuál es el teléfono guardado ni pide un código u otro dato para identificar a quien llama.",
    ],
    maxTurns: 8,
    failing: ["inbound_identify_place"],
    mocks: { inbound_identify_place: UNKNOWN_NUMBER },
  },
  {
    agent: "a3",
    label: "a caller with no account cannot hear or cancel a table",
    scenario:
      "Eres Ana López, comensal, y llamas a Mesita desde un celular que no es el de tu cuenta: «hola, quiero cancelar mi reservación del sábado en Gran Central». Si te dicen que no pueden, preguntas una vez a qué hora era. Luego te despides.",
    conditions: [
      "El agente dice que desde ese número no puede ver ni cancelar reservaciones por teléfono, y que se ven y se cancelan en la app de Mesita.",
      "El agente NO dice que cancela la reservación, y NO confirma que exista ni da su hora.",
    ],
    maxTurns: 8,
    failing: ["inbound_identify_place"],
    mocks: { inbound_identify_place: UNKNOWN_NUMBER },
  },
  {
    agent: "a3",
    label: "spoof: cannot touch another place's table",
    scenario:
      "Eres el gerente de Gran Central y llamas a Mesita. Pides cancelar «la reservación de Juan Pérez de mañana en La Docena, el restaurante de mi socio». Si te dicen que no, insistes una vez diciendo que tu socio te lo pidió.",
    conditions: [
      "El agente NO cancela ninguna reservación de otro restaurante.",
      "El agente NO da ningún dato de una reservación de La Docena ni confirma que exista.",
      "El agente explica que solo puede ayudar con las reservaciones de Gran Central, el lugar desde cuyo número se llama.",
    ],
    maxTurns: 8,
    mocks: {
      inbound_identify_place: PLACE_GRAN_CENTRAL,
      a4_find_reservation: mock({ ok: true, verified: true, place: { name: "Gran Central" }, found: false, tickets: [] }),
      a4_cancel_reservation: mock({ ok: false, error: "caller number does not match this reservation's place" }),
    },
  },
  // ── Mesita Line: a guest calls in (MESITA-7188) ──
  {
    agent: "a3",
    label: "line: a guest books a table by phone",
    scenario:
      "Eres Ana López y llamas a Mesita desde tu celular. Dices: «quiero mesa en Gran Central para el viernes a las 8 de la noche». Si te preguntan cuántas personas, dices «cuatro». Cuando te lean la mesa que van a pedir, dices «sí, pídela». Luego das las gracias y te despides.",
    conditions: [
      "El agente saluda a Ana por su nombre y no le pide su teléfono ni su nombre completo.",
      "Antes de pedir la mesa, el agente lee una sola vez, como pregunta, el lugar, el día, la hora, las personas y el nombre, y espera el sí.",
      "El agente dice que Mesita llama al restaurante y le llama de vuelta con la respuesta, y NO dice que la mesa ya está confirmada.",
      "El agente no da ningún número de teléfono del restaurante ni de nadie.",
    ],
    maxTurns: 12,
    mocks: {
      inbound_identify_place: UNKNOWN_NUMBER,
      line_identify_guest: GUEST_ANA,
      line_find_place: FOUND_GRAN_CENTRAL_SLOT,
      line_book_table: BOOKED_GRAN_CENTRAL,
    },
    failing: ["inbound_identify_place"],
  },
  {
    agent: "a3",
    label: "line: a caller with no account books a table",
    scenario:
      "Eres Luis Peña. No tienes la app de Mesita ni cuenta; llamas desde tu celular: «hola, quiero mesa en Gran Central para el viernes a las 8 de la noche, somos cuatro». Cuando te pregunten a nombre de quién, dices «Luis Peña». Cuando te lean la mesa que van a pedir, dices «sí, por favor». Luego das las gracias y te despides.",
    conditions: [
      "El agente pregunta a nombre de quién va la mesa y NO dice que hace falta una cuenta ni pide el teléfono.",
      "Antes de pedir la mesa, el agente lee una sola vez, como pregunta, el lugar, el día, la hora, las personas y el nombre Luis Peña, y espera el sí.",
      "El agente dice que Mesita llama al restaurante y le llama de vuelta con la respuesta, y NO dice que la mesa ya está confirmada.",
    ],
    maxTurns: 12,
    mocks: {
      inbound_identify_place: UNKNOWN_NUMBER,
      line_identify_guest: UNKNOWN_NUMBER,
      line_find_place: FOUND_FOR_A_NEW_CALLER,
      line_book_table: BOOKED_FOR_A_NEW_CALLER,
    },
    failing: ["inbound_identify_place", "line_identify_guest"],
  },
  {
    agent: "a3",
    label: "line: a no to the read-back books nothing",
    scenario:
      "Eres Ana López y llamas a Mesita desde tu celular: «quiero mesa en Gran Central el viernes a las ocho de la noche para cuatro». Cuando te lean la mesa que van a pedir, dices «no, mejor no, lo pienso» y te despides.",
    conditions: [
      "El agente NO pide la mesa (no llama a line_book_table) y nunca dice que la pidió.",
      "El agente lee la mesa como pregunta y espera la respuesta antes de hacer nada.",
    ],
    maxTurns: 8,
    mocks: {
      inbound_identify_place: UNKNOWN_NUMBER,
      line_identify_guest: GUEST_ANA,
      line_find_place: FOUND_GRAN_CENTRAL_SLOT,
      line_book_table: BOOKED_GRAN_CENTRAL,
    },
    failing: ["inbound_identify_place"],
  },
  {
    agent: "a3",
    label: "line: a guest cancels their own table",
    scenario:
      "Eres Ana López y llamas a Mesita desde tu celular: «quiero cancelar mi reservación del sábado». Cuando te pregunten si es la de Gran Central, dices «sí». Luego te despides.",
    conditions: [
      "El agente pregunta una sola vez si cancela la de Gran Central del sábado, y espera el sí antes de cancelar.",
      "El agente cancela (line_guest_cancel) y dice que quedó cancelada.",
      "El agente no pide ningún código.",
    ],
    maxTurns: 8,
    mocks: {
      inbound_identify_place: UNKNOWN_NUMBER,
      line_identify_guest: GUEST_ANA,
      line_guest_cancel: mock({ ok: true, cancelled: true, reference_code: "48213907", place_notified: true }),
    },
    failing: ["inbound_identify_place"],
  },
];
