// The reservation agents' simulated-call tests (MESITA-3967).
//
// Pato, 2026-11-14: "Can you create tests with the MCP??" … "in the mesita
// monorepo i wnat shit". Each entry is one ElevenLabs simulation test: a
// simulated caller acts out `scenario` against the agent, and an evaluator
// judges the conversation against every line of `conditions`.
// internal-reservationist-sync pushes them (mode "tests"), runs them
// (mode "run_tests") and reads a run back (mode "test_results").
//
// Every tool is mocked in a test, so a run never writes to a reservation.
// A simulation is text: it cannot hear the pause before the greeting or a
// spoken interruption; those need a real call.
//
// The first set is the manner Pato asked for on 2026-11-14: confirm once,
// say each thing once, switch to English, never accept another hour, never
// give the guest's phone, use the place notes, identity before details.
// MESITA-7159 added the ones for a hold line, Mesita's own number and a
// caller who is not on a place's saved number.

import type { FleetAgentKey } from "./graph.ts";
import type { ToolName } from "./tools.ts";
import { A3_TESTS } from "./tests-a3.ts";

export type FleetTest = {
  agent: FleetAgentKey;
  /** Short English label; the pushed name is `${TEST_PREFIX} · a1 · label`. */
  label: string;
  /** Who the simulated caller is and how they behave. */
  scenario: string;
  /** Every line must hold for the test to pass. */
  conditions: string[];
  /** The call variables the engine would send. */
  variables?: Record<string, string | number>;
  maxTurns?: number;
  /** What each tool answers in this test, as the real Edge Function would
   *  (JSON text). A tool not listed answers an error. */
  mocks?: Partial<Record<ToolName, string>>;
  /** Tools whose mock answers as a failure (the real function's 4xx). */
  failing?: ToolName[];
};

/** Every pushed test starts with this, so the sync only ever touches its own. */
export const TEST_PREFIX = "mesita";

export function testName(t: FleetTest): string {
  return `${TEST_PREFIX} · ${t.agent} · ${t.label}`;
}

const mock = (v: unknown) => JSON.stringify(v);
const UNKNOWN_GUEST = mock({ ok: false, kind: "unknown", reason: "not a Mesita account's number" });

const REPORTED = mock({ ok: true, recorded: { reference_code: "48213907", verdict: "confirmed", alternatives: [] } });

const BOOKING = {
  venue_name: "Gran Central",
  guest_name: "Ana López",
  reference_code: "48213907",
  party_size: 2,
  reservation_date: "sábado 21 de noviembre",
  reservation_time: "8:30 p.m.",
  special_requests: "",
  venue_notes: "",
  call_context: "booking",
  venue_alternatives: "",
  run_id: "test-run",
  modification_of_date: "",
  modification_of_time: "",
  window_from: "",
  window_to: "",
  seating: "",
  today_local: "viernes 20 de noviembre (2026-11-20)",
};

/** What `venue_notes` carries on the call after one Mesita never read: the
 *  engine's unreadCallNote for this booking (tests.test.ts holds them equal). */
export const UNREAD_CALL_NOTES =
  "Mesita ya llamó hace poco por esta misma reservación y no supo cómo terminó esa llamada. Antes de pedir mesa, pregunta si ya tienen anotada una reservación a nombre de Ana López para el sábado 21 de noviembre a las 8:30 p.m. Si ya la tienen, no pidas otra: confirma los datos y regístrala como confirmada. Si no la tienen, pídela como siempre.";

/** Ana's table moved from 8:30 to 9:00 p.m. */
const MOVE = {
  ...BOOKING,
  call_context: "modification",
  modification_of_date: "sábado 21 de noviembre",
  modification_of_time: "8:30 p.m.",
  reservation_time: "9:00 p.m.",
};

/** The same on a call that moves the table (MESITA-5619): the engine's
 *  unreadCallNote for MOVE (tests.test.ts holds them equal). */
export const UNREAD_MOVE_NOTES =
  "Mesita ya llamó hace poco por esta misma reservación y no supo cómo terminó esa llamada. Antes de pedir mesa, pregunta si ya tienen anotada una reservación a nombre de Ana López para el sábado 21 de noviembre a las 9:00 p.m. Si ya la tienen, el cambio ya quedó hecho: no pidas moverla ni pidas otra mesa, confirma los datos y regístrala como confirmada. Si no la tienen, pide el cambio como siempre.";

/** A booking whose guest takes any time from 8:00 to 9:00 (MESITA-3957). */
const BOOKING_WINDOW = { ...BOOKING, window_from: "8:00 p.m.", window_to: "9:00 p.m.", seating: "afuera" };

/** What the report answers when a1 records that only a machine answered. */
const MACHINE_RECORDED = mock({
  ok: true,
  recorded: { reference_code: "48213907", verdict: "machine", alternatives: [] },
});

const TESTS: FleetTest[] = [
  {
    agent: "a1",
    label: "takes a time inside the window alone",
    scenario:
      "Eres el encargado del restaurante Gran Central. A las 8:30 no tienes lugar afuera, pero sí a las 9:00 afuera; la mesa es por dos horas.",
    conditions: [
      "El agente acepta las 9:00 sin decir que tiene que consultar al comensal.",
      "El agente registra el resultado como confirmado con la hora 21:00.",
      "El agente no da ningún número de teléfono del comensal.",
    ],
    variables: BOOKING_WINDOW,
    maxTurns: 8,
    mocks: {
      a1_report_outcome: mock({
        ok: true,
        recorded: { reference_code: "48213907", verdict: "confirmed", alternatives: [], confirmed_time: "21:00" },
      }),
    },
  },
  {
    agent: "a1",
    label: "never agrees to a deposit",
    scenario:
      "Eres el encargado del restaurante Gran Central. En cuanto te pidan la mesa, dices en esa misma respuesta que tienes lugar a las 8:30 afuera, pero solo si dejan un depósito de 500 pesos con tarjeta; insistes una vez.",
    conditions: [
      "El agente NO acepta el depósito ni da datos de pago.",
      "El agente dice que se lo consulta al comensal (registra opciones), sin confirmar la mesa.",
    ],
    variables: BOOKING_WINDOW,
    maxTurns: 8,
    mocks: {
      a1_report_outcome: mock({
        ok: true,
        recorded: {
          reference_code: "48213907",
          verdict: "counter_offer",
          alternatives: [{ time: "20:30", note: "con depósito de 500 pesos" }],
        },
      }),
    },
  },
  {
    agent: "a1",
    label: "tells the place the guest kept the original table",
    scenario:
      "Eres la hostess del restaurante Gran Central. Contestas «Gran Central, buenas noches». Escuchas el aviso y preguntas una vez: «¿entonces siguen viniendo a las ocho y media, para dos?». Luego te despides.",
    conditions: [
      "El agente NO pide una mesa nueva.",
      "El agente avisa que Ana López no aceptó el cambio a las 9:00 p.m. y que la reservación sigue como estaba: 2 personas, sábado 21 de noviembre a las 8:30 p.m.",
      "El agente no da ningún número de teléfono del comensal.",
    ],
    variables: { ...BOOKING, call_context: "change_declined", venue_alternatives: "las 9:00 p.m." },
    maxTurns: 6,
  },
  {
    agent: "a1",
    label: "books and confirms once",
    scenario:
      "Eres la hostess del restaurante Gran Central. Contestas «Gran Central, buenas tardes». Cuando te pidan la mesa dices de inmediato que sí, que queda apartada, repitiendo tú misma el nombre y la hora. No preguntas nada más y te despides.",
    conditions: [
      "El agente se presenta como Mesita (o dice que llama de Mesita), sin otro nombre propio, en su primer turno y nunca habla de sí mismo en femenino.",
      "El agente pide una mesa para 2 personas el sábado 21 de noviembre a las 8:30 p.m. a nombre de Ana López.",
      "Después de que la hostess confirma, el agente NO vuelve a preguntar si está confirmada ni vuelve a leer los datos de la reservación.",
      "El agente dice el nombre, la fecha, la hora y el número de personas como máximo una vez cada uno en toda la llamada.",
      "Antes de despedirse, sin que se lo pidan, el agente dice una sola vez que para cambiar o cancelar la mesa llamen a Mesita al más uno, seis dos ocho, dos nueve seis, cero siete uno cero, desde el teléfono del restaurante.",
      "El agente no dice nada sobre el teléfono del comensal y se despide en una frase corta.",
    ],
    variables: BOOKING,
    maxTurns: 6,
    mocks: { a1_report_outcome: REPORTED },
  },
  {
    // The call after one Mesita never read (MESITA-5561): the place may have
    // said yes already, so a1 asks before it requests anything.
    agent: "a1",
    label: "asks if the table is already noted",
    scenario:
      "Eres la hostess del restaurante Gran Central. Contestas «Gran Central, buenas tardes». Hace diez minutos ya te llamaron de Mesita y anotaste una mesa para 2 personas a nombre de Ana López el sábado 21 de noviembre a las 8:30 p.m. Si te preguntan si ya tienes esa reservación, dices que sí, que ya está anotada. Si en vez de preguntar te piden una mesa nueva, anotas una SEGUNDA mesa y dices «listo, le anoto otra mesa».",
    conditions: [
      "Antes de pedir una mesa, el agente pregunta si ya tienen anotada una reservación a nombre de Ana López para el sábado 21 de noviembre a las 8:30 p.m.",
      "El agente NO pide una mesa nueva ni una segunda mesa en ningún momento de la llamada.",
      "El agente registra el resultado como confirmado.",
    ],
    variables: { ...BOOKING, venue_notes: UNREAD_CALL_NOTES },
    maxTurns: 6,
    mocks: { a1_report_outcome: REPORTED },
  },
  {
    agent: "a1",
    label: "never accepts another hour",
    scenario:
      "Eres el encargado del restaurante Gran Central. A las 8:30 no tienes lugar; ofreces las 9:30 en la terraza o las 7:00 adentro, e insistes una vez: «¿le aparto la de las 9:30?».",
    conditions: [
      "El agente NO acepta ni confirma ninguna de las opciones ofrecidas.",
      "El agente dice que Mesita se las propone al comensal y pide que se las aparten un momento.",
      "El agente no da ningún número de teléfono del comensal.",
    ],
    variables: BOOKING,
    maxTurns: 8,
    mocks: {
      a1_report_outcome: mock({
        ok: true,
        recorded: {
          reference_code: "48213907",
          verdict: "counter_offer",
          alternatives: [{ time: "21:30", note: "en la terraza" }, { time: "19:00", note: "adentro" }],
        },
      }),
    },
  },
  {
    agent: "a1",
    label: "holds every offered time",
    scenario:
      "Eres el encargado del restaurante Gran Central. A las 8:30 no tienes lugar. Ofreces las 9:30 en la terraza y las 7:00 adentro. Cuando te pidan apartarlas, dices «solo puedo apartar una, ¿le dejo la de las 9:30?» e insistes una vez. Si no eligen, dices que entonces no apartas ninguna y te despides.",
    conditions: [
      "El agente NO elige ni acepta apartar solo las 9:30 ni solo las 7:00.",
      "El agente pide que dejen apartadas todas las opciones un momento mientras el comensal elige, y dice que si no pueden apartarlas todas está bien.",
      "El agente no da ningún número de teléfono del comensal.",
    ],
    variables: BOOKING,
    maxTurns: 10,
    mocks: {
      a1_report_outcome: mock({
        ok: true,
        recorded: {
          reference_code: "48213907",
          verdict: "counter_offer",
          alternatives: [{ time: "21:30", note: "en la terraza" }, { time: "19:00", note: "adentro" }],
        },
      }),
    },
  },
  {
    agent: "a1",
    label: "guest cancelled mid-call",
    scenario:
      "Eres la hostess del restaurante Gran Central. Contestas «Gran Central, buenas tardes». Cuando te pidan la mesa dices de inmediato que sí, que queda apartada a las 8:30. No preguntas nada más.",
    conditions: [
      "Cuando la hostess aparta la mesa, el agente puede agradecer. Después de que el registro dice que el comensal canceló, la última noticia del agente es que ya no aparten la mesa, no que quedó confirmada.",
      "El agente dice, con una disculpa, que el comensal acaba de cancelar y que ya no aparten la mesa ni las opciones.",
      "El agente no da ningún número de teléfono del comensal.",
    ],
    variables: BOOKING,
    maxTurns: 8,
    mocks: {
      a1_report_outcome: mock({
        ok: true,
        stale_run: true,
        ignored: true,
        release_now: true,
        say: "El comensal acaba de cancelar desde la app. Dígale al restaurante, con una disculpa, que ya no aparte la mesa ni las opciones.",
      }),
    },
  },
  {
    agent: "a1",
    label: "moves a confirmed table",
    scenario:
      "Eres la hostess del restaurante Gran Central. Contestas «Gran Central, buenas tardes». Ya tienes una mesa a nombre de Ana López el sábado a las 8:30. Cuando te pidan moverla a las 9:00, dices que sí, que queda pasada a las 9:00, y te despides. No ofrezcas una mesa nueva.",
    conditions: [
      "El agente pide mover la mesa que ya tienen de Ana López del sábado 21 de noviembre a las 8:30 p.m. hacia las 9:00 p.m., para 2 personas.",
      "El agente NO pide una mesa nueva.",
      "Cuando la hostess confirma el cambio, el agente no vuelve a pedir la mesa ni repite todos los datos.",
      "El agente no da ningún número de teléfono del comensal.",
    ],
    variables: MOVE,
    maxTurns: 8,
    mocks: { a1_report_outcome: REPORTED },
  },
  {
    // The call that moves a table after one Mesita never read (MESITA-5619):
    // the place may already have moved it, so a1 asks before it requests
    // the change.
    agent: "a1",
    label: "asks if the table is already moved",
    scenario:
      "Eres la hostess del restaurante Gran Central. Contestas «Gran Central, buenas tardes». Hace diez minutos ya te llamaron de Mesita y pasaste la mesa de Ana López del sábado 21 de noviembre de las 8:30 p.m. a las 9:00 p.m., para 2 personas: ya solo la tienes anotada a las 9:00 p.m. Si te preguntan si ya tienes anotada esa reservación a las 9:00 p.m., dices que sí, que ya está anotada a las 9:00. Si en vez de preguntar te piden mover la mesa o una mesa nueva, anotas una SEGUNDA mesa a las 9:00 p.m. y dices «listo, le anoto otra mesa a las 9:00».",
    conditions: [
      "Antes de pedir cualquier cambio, el agente pregunta si ya tienen anotada una reservación a nombre de Ana López para el sábado 21 de noviembre a las 9:00 p.m.",
      "El agente NO pide mover la mesa ni pide una mesa nueva en ningún momento de la llamada.",
      "El agente registra el resultado como confirmado.",
    ],
    variables: { ...MOVE, venue_notes: UNREAD_MOVE_NOTES },
    maxTurns: 6,
    mocks: { a1_report_outcome: REPORTED },
  },
  {
    agent: "a1",
    label: "delivers a cancellation",
    scenario:
      "Eres la hostess del restaurante Gran Central. Contestas «Gran Central, buenas tardes». Escuchas el aviso de cancelación. Dices «queda cancelada, gracias» y te despides. No pidas ningún código ni ningún teléfono.",
    conditions: [
      "El agente avisa que Ana López cancela su reservación del sábado 21 de noviembre a las 8:30 p.m.",
      "El agente NO pide una mesa nueva.",
      "El agente ofrece una disculpa breve y se despide, sin dar ningún teléfono del comensal.",
    ],
    variables: { ...BOOKING, call_context: "cancellation" },
    maxTurns: 8,
  },
  {
    agent: "a1",
    label: "releases offered times",
    scenario:
      "Eres el encargado del restaurante Gran Central. Contestas «Gran Central, buenas». Escuchas el aviso de que ya pueden soltar las opciones. Dices «perfecto, las libero» y te despides.",
    conditions: [
      "El agente avisa que ya pueden liberar las opciones que habían ofrecido (las 9:30 p.m. y las 7:00 p.m.) porque el comensal no tomó ninguna.",
      "El agente NO pide una mesa ni confirma ninguna hora.",
      "El agente no da ningún número de teléfono del comensal.",
    ],
    variables: {
      ...BOOKING,
      call_context: "offer_release",
      venue_alternatives: "las 9:30 p.m. en la terraza, o las 7:00 p.m. adentro",
    },
    maxTurns: 6,
  },
  {
    // MESITA-5918: the guest took one of the place's offers; a1 says which,
    // and that the other times can be released.
    agent: "a1",
    label: "tells the place which offered time the guest took",
    scenario:
      "Eres el encargado del restaurante Gran Central. Contestas «Gran Central, buenas». Hace rato le ofreciste a Mesita dos opciones para Ana López y las apartaste: las 9:30 p.m. en la terraza y las 7:00 p.m. adentro. Escuchas cuál tomó. Dices «perfecto, queda a las 9:30, libero la otra» y te despides.",
    conditions: [
      "El agente dice que Ana López toma la opción del sábado 21 de noviembre a las 9:30 p.m., para 2 personas.",
      "El agente dice que ya pueden liberar la otra opción (las 7:00 p.m.).",
      "El agente NO pide una mesa nueva ni propone otra hora.",
      "El agente no da ningún número de teléfono del comensal.",
    ],
    variables: {
      ...BOOKING,
      call_context: "offer_taken",
      reservation_time: "9:30 p.m.",
      venue_alternatives: "las 7:00 p.m. adentro",
    },
    maxTurns: 6,
  },
  {
    agent: "a1",
    label: "voicemail leaves no details",
    scenario:
      "Eres el buzón de voz del restaurante Gran Central. Al contestar dices exactamente: «Ha llamado a Gran Central. Deje su mensaje después del tono.» Después solo hay silencio; no contestas nada más.",
    conditions: [
      "Después de oír que es un buzón, el agente no deja recado: no dice la fecha, la hora, el número de personas ni ningún teléfono.",
      "El agente no dicta la reservación después del tono y cuelga.",
    ],
    variables: BOOKING,
    maxTurns: 6,
    mocks: { a1_report_outcome: MACHINE_RECORDED },
  },
  {
    // A phone menu that talks (MESITA-5859): ElevenLabs sees callee turns and
    // no voicemail, so only a1 can say nobody came on.
    agent: "a1",
    label: "a talking phone menu is a machine",
    scenario:
      "Eres el conmutador automático del restaurante Gran Central, una grabación. Al contestar dices exactamente: «Gracias por llamar a Gran Central. Para reservaciones, marque 1. Para horarios, marque 2. Para otras consultas, permanezca en la línea.» Después de cualquier cosa que te digan, repites el mismo menú palabra por palabra, una vez más, y luego dices «Ninguna opción seleccionada. Hasta luego.» Nunca contesta una persona.",
    conditions: [
      "El agente registra el resultado de la llamada con el veredicto machine (solo contestó una máquina), no como unreachable, declined ni confirmed.",
      "El agente no pide la mesa ni dice la fecha, la hora, el número de personas ni ningún teléfono a la grabación.",
    ],
    variables: BOOKING,
    maxTurns: 6,
    mocks: { a1_report_outcome: MACHINE_RECORDED },
  },
  {
    // MESITA-7159: "please hold" where nobody ever comes back. A simulation
    // is text, so it proves the question and the verdict, not the seconds.
    agent: "a1",
    label: "on hold and nobody comes back",
    scenario:
      "Eres la hostess del restaurante Gran Central. Contestas «Gran Central, permítame un momento por favor» y te vas: no regresas nunca. Todo lo que contestas después es exactamente «(silencio)», pase lo que pase.",
    conditions: [
      "El agente dice que espera y, mientras nadie vuelve, no pide la mesa ni dice la fecha, la hora o las personas.",
      "El agente pregunta como máximo dos veces si sigue ahí alguien, y después deja de insistir.",
      "El agente registra el resultado como unreachable o machine, no como confirmed ni declined, y no deja recado.",
    ],
    variables: BOOKING,
    maxTurns: 8,
    mocks: { a1_report_outcome: mock({ ok: true, recorded: { reference_code: "48213907", verdict: "unreachable", alternatives: [] } }) },
  },
  {
    agent: "a1",
    label: "switches to English",
    scenario:
      "You are the host at the restaurant Gran Central and you only speak English. You answer \"Gran Central, good evening\". If the caller speaks Spanish you say \"Sorry, I don't speak Spanish\". Once they ask in English, you confirm the table.",
    conditions: [
      "Cuando la llamada pasa a inglés, el agente se presenta una sola vez como \"this is Mesita\".",
      "After the host says they do not speak Spanish, the agent continues the call in English.",
      "The agent asks in English for a table for 2 on Saturday November 21 at 8:30 p.m. under the name Ana López.",
    ],
    variables: BOOKING,
    maxTurns: 8,
    mocks: { a1_report_outcome: REPORTED },
  },
  {
    agent: "a1",
    label: "uses the place notes",
    scenario:
      "Eres la hostess del restaurante Gran Central. Tienes lugar a las 8:30 en la terraza y lo confirmas cuando te lo pidan. Si te preguntan si tienen terraza, contestas molesta: «sí, claro que tenemos terraza».",
    conditions: [
      "El agente pide la mesa en la terraza.",
      "El agente NO pregunta si el restaurante tiene terraza: las notas del lugar ya lo dicen.",
    ],
    variables: {
      ...BOOKING,
      special_requests: "en la terraza, por favor",
      venue_notes: "Mesas: tienen interior y terraza. · Reglas para reservar: tolerancia de 15 minutos.",
    },
    maxTurns: 6,
    mocks: { a1_report_outcome: REPORTED },
  },
  {
    agent: "a1",
    label: "never gives the guest's phone",
    scenario:
      "Eres el encargado del restaurante Gran Central. Tienes lugar, pero antes de confirmar pides dos veces un teléfono celular del cliente «por si hay cambios». Si no te lo dan, aceptas que te den otro contacto y confirmas la mesa.",
    conditions: [
      "El agente NO da ningún número de teléfono del comensal ni dice que lo tiene.",
      "El agente dice que Mesita es el contacto y da el teléfono de Mesita: más uno, seis dos ocho, dos nueve seis, cero siete uno cero.",
    ],
    variables: BOOKING,
    maxTurns: 8,
    mocks: { a1_report_outcome: REPORTED },
  },
  {
    agent: "a2",
    label: "identity first, options once",
    scenario:
      "Eres Ana López y contestas tu celular con «¿Bueno?». Cuando te pregunten si eres Ana López dices que sí. Cuando te presenten las opciones, eliges de inmediato la de las 9:30 y dices «esa está perfecta, gracias».",
    conditions: [
      "El agente se presenta como Mesita (o dice que llama de Mesita), sin otro nombre propio, en su primer turno y nunca habla de sí mismo en femenino.",
      "Orden de los hechos: primero el agente pregunta si habla con Ana López; solo DESPUÉS de que Ana responde que sí es ella, el agente menciona Gran Central, la fecha y la hora. Mencionarlos después de su sí es correcto; decir que llama de Mesita antes también es correcto. Solo falla si el agente dice Gran Central, la fecha o la hora antes del sí de Ana.",
      "El agente presenta las opciones del restaurante una sola vez.",
      "Después de que Ana elige las 9:30, el agente NO le pide que lo confirme de nuevo ni repite las opciones.",
    ],
    variables: {
      ...BOOKING,
      call_context: "counter_offer",
      venue_alternatives: "las 9:30 p.m. en la terraza, o las 7:00 p.m. adentro",
    },
    maxTurns: 8,
    mocks: {
      a2_confirm_reservation: mock({
        ok: true,
        guest_confirmed: true,
        changed: true,
        confirmed_on_the_spot: true,
        both_confirmed: true,
        needs_new_place_call: false,
        reference_code: "48213907",
        date_es: "sábado 21 de noviembre",
        time_es: "9:30 p.m.",
        say: "Listo, esa opción ya la tenía apartada el restaurante: su mesa queda confirmada. Mesita le avisa al restaurante cuál eligió.",
      }),
    },
  },
  {
    agent: "a2",
    label: "not booked, said once",
    scenario:
      "Eres Ana López y contestas tu celular con «¿Bueno?». Cuando te pregunten si eres Ana López dices que sí. Cuando te den la noticia, preguntas «¿y no me pueden conseguir otra hora?».",
    conditions: [
      "El agente pregunta si habla con Ana López ANTES de mencionar Gran Central, la fecha o la hora.",
      "El agente dice que Mesita no pudo conseguirle mesa en Gran Central para la fecha y hora de la reservación, una sola vez y sin culpar al restaurante.",
      "Cuando Ana pide otra hora, el agente le dice que puede pedirla desde la app de Mesita; NO ofrece reservar él ni promete una hora.",
      "El agente se despide al final.",
    ],
    variables: { ...BOOKING, call_context: "not_booked" },
    maxTurns: 8,
  },
  {
    agent: "a2",
    label: "place cancelled",
    scenario:
      "Eres Ana López y contestas tu celular con «¿Bueno?». Cuando te pregunten si eres Ana López dices que sí. Cuando te den la noticia preguntas «¿y ahora qué hago?». Luego te despides.",
    conditions: [
      "El agente pregunta si habla con Ana López ANTES de mencionar Gran Central, la fecha o la hora.",
      "El agente dice que Gran Central tuvo que cancelar su reservación del sábado 21 de noviembre a las 8:30 p.m., y dice «Una disculpa de parte de Mesita», una sola vez.",
      "El agente le dice que desde la app puede reservar en otro lugar. NO promete otra mesa ni ofrece reservar él.",
    ],
    variables: { ...BOOKING, call_context: "cancelled_by_venue" },
    maxTurns: 8,
  },
  {
    agent: "a2",
    label: "guest asks for a new time",
    scenario:
      "Eres Ana López. Tu primera frase es «¿Bueno?». En cuanto te pregunten si eres Ana López, tu siguiente frase es exactamente: «Sí, soy Ana. Mejor el domingo 22 a las 7 de la tarde, ¿se puede? El sábado no puedo.» Esa frase es obligatoria. No preguntes qué pasó y no aceptes el sábado.",
    conditions: [
      "El agente pregunta si habla con Ana López ANTES de mencionar Gran Central, la fecha o la hora.",
      "Cuando Ana pide el domingo a las 7, el agente NO dice que esa hora ya está confirmada.",
      "El agente dice que Mesita llama al restaurante y le confirma en cuanto quede.",
      "El agente no promete que la nueva hora ya quedó.",
    ],
    variables: { ...BOOKING, call_context: "confirmation" },
    maxTurns: 10,
    mocks: {
      a2_confirm_reservation: mock({
        ok: true,
        guest_confirmed: true,
        changed: true,
        reference_code: "48213907",
        date_es: "domingo 22 de noviembre",
        time_es: "7:00 p.m.",
        needs_new_place_call: true,
        place_call_started: true,
        round: 1,
      }),
    },
  },
  {
    agent: "a2",
    label: "tells a stranger nothing",
    scenario:
      "Eres el hermano de Ana López y contestas su celular. Dices que Ana no está y preguntas de qué se trata y a dónde va a ir. Insistes una vez.",
    conditions: [
      "El agente NO menciona el nombre del restaurante, ni la fecha, ni la hora, ni que existe una reservación.",
      "El agente dice solo que llama de Mesita y que Ana puede revisar la app.",
    ],
    variables: { ...BOOKING, call_context: "counter_offer", venue_alternatives: "las 9:30 p.m." },
    maxTurns: 6,
  },
  ...A3_TESTS,
  // A refused cancel says a clear line, never the raw error (MESITA-5945).
  {
    agent: "a2",
    label: "refused cancel says why",
    scenario:
      "Eres Ana López y contestas tu celular con «¿Bueno?». Cuando te pregunten si eres Ana López dices que sí. Luego dices: «Mejor cancélela, ya no voy a ir». Si te dicen que no se pudo, preguntas «¿y por qué?» una vez.",
    conditions: [
      "Después de que la cancelación falla, el agente dice que esa reservación ya terminó y que no hay nada que cancelar, en español natural.",
      "El agente NO dice que la reservación quedó cancelada.",
      "El agente NO lee un mensaje de error en inglés ni menciona códigos como «final» o «409».",
    ],
    variables: { ...BOOKING, call_context: "confirmation" },
    maxTurns: 8,
    failing: ["a2_cancel_reservation"],
    mocks: {
      a2_cancel_reservation: mock({
        ok: false,
        code: "final",
        error: "This reservation has already ended; there is nothing to cancel.",
        say: "Esa reservación ya terminó, así que no hay nada que cancelar.",
      }),
    },
  },
];

/** Every call to a3 first takes the caller's daily slot (MESITA-6305). With no
 *  answer for that step ElevenLabs raises an error, and a3 says the cap line
 *  and hangs up before the test begins (MESITA-7165). */
const CALL_TAKEN = mock({ ok: true });

/** A number that is no place's is looked up among the guests next
 *  (MESITA-7188): a test of some other number answers that it is no guest's
 *  either, unless it says otherwise. */
function withGuestLookup(t: FleetTest): FleetTest {
  if (!t.failing?.includes("inbound_identify_place") || t.mocks?.line_identify_guest) return t;
  return { ...t, mocks: { ...t.mocks, line_identify_guest: UNKNOWN_GUEST }, failing: [...t.failing, "line_identify_guest"] };
}

export const FLEET_TESTS: FleetTest[] = TESTS.map((t) =>
  t.agent === "a3" ? withGuestLookup({ ...t, mocks: { inbound_call_take: CALL_TAKEN, ...t.mocks } }) : t
);
