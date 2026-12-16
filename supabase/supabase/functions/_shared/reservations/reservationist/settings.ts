// Voice, LLM, speech recognition, turn-taking and conversation settings — the
// same for all three agents, in code. Seeded 2026-11-09 from the live a1
// (agent_0101kyjcfjecfk69ty20rmcf12gn); before that they lived only in the
// ElevenLabs console and were copied from a1 at agent creation.
// internal-reservationist-sync mode "fleet" pushes them on every run.

import { MESITA_LINE } from "../../integrations/elevenlabs/elevenlabs.ts";
import { RETRY_SEED } from "../reservations-config.ts";

export const LANGUAGE = "es";

const DIGITS_ES = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve"];

/** A phone the way a person says it: "más uno, seis dos ocho, …". */
export function spokenPhone(e164: string): string {
  const m = /^\+(1|\d{2})(\d{3})(\d{3})(\d{4})$/.exec(e164);
  if (!m) throw new Error(`spokenPhone: not a 10-digit line with its country code: ${e164}`);
  const say = (group: string) => [...group].map((d) => DIGITS_ES[Number(d)]).join(" ");
  return `más ${m.slice(1).map(say).join(", ")}`;
}

/** Mesita's one line as a1 leaves it with a place (MESITA-7159). */
export const MESITA_LINE_SPOKEN = spokenPhone(MESITA_LINE);

/**
 * The agent has no name of its own: it presents itself as Mesita (MESITA-4927,
 * Pato 2026-11-24; it was Mesi, MESITA-4620). Calls out open with «Le llamo de
 * Mesita»; calls in with «Soy Mesita». The voice is the woman again
 * (Pato, 2026-11-26, MESITA-5017), and she speaks of herself in feminine.
 */
export const AGENT_NAME = "Mesita";
export const AGENT_SELF =
  `Eres el agente de reservaciones de ${AGENT_NAME} y te presentas como ${AGENT_NAME}, sin otro nombre propio (mujer: habla de ti en femenino).`;

// claude-haiku-4-5. haiku-5-5 (10x cheaper) was tried 2026-11-14 and failed
// 3 of 13 simulated calls, every time at a tool node whose inputs the model
// fills (MESITA-4026); reliability is the product. The workflow stays shaped
// for a small model: webhooks fire only from tool nodes and the caller's lane
// is picked by a tool result, never by the LLM (MESITA-4022).
export const LLM = {
  llm: "claude-haiku-4-5",
  temperature: 0.5,
  max_tokens: -1,
};

/** The shared-library name the fleet sync searches to add the voice (MESITA-4624). */
export const TTS_VOICE_NAME = "Jess";

export const TTS = {
  model_id: "eleven_flash_v2_5",
  // Jess, the female voice, on Pato's word (2026-11-26, MESITA-5017).
  voice_id: "x5O3bgPT2grYhry6qmWR",
  speed: 1,
  stability: 0.5,
  similarity_boost: 0.75,
  optimize_streaming_latency: 3,
  agent_output_audio_format: "pcm_16000",
};

export const ASR = {
  provider: "scribe_realtime",
  quality: "high",
  user_input_audio_format: "pcm_16000",
  keywords: [] as string[],
};

export const TURN = {
  mode: "turn",
  turn_model: "turn_v3",
  turn_timeout: 7,
  turn_eagerness: "normal",
  // A dead line hangs up after 30 s of silence instead of running to the
  // call's own limit (metered minutes; MESITA-6303, Pato: no long call may
  // run up a scary invoice). skip_turn pauses this clock while it waits.
  silence_end_call_timeout: 30,
};

/**
 * Calls Mesita PLACES (a1, a2) open with no first message: the agent waits
 * for the other side to speak ("¿Bueno?"), at most this many seconds, and
 * only then greets (MESITA-3961, Pato: "the agent starts speaking like
 * immediatly after the call starts, give him some seconds").
 */
export const TURN_OUTBOUND = { ...TURN, initial_wait_time: 3 };

/**
 * Languages an agent may switch to mid-call (MESITA-3961, Pato: "enable
 * language swithcing"). The language_detection built-in below does the
 * switch; Spanish stays the default.
 */
export const LANGUAGE_PRESETS: Record<string, unknown> = {
  en: { overrides: { agent: { language: "en" } } },
};

// The agents' own limit: every call ends at 5 minutes (MESITA-6303,
// MESITA-7159). Real calls average under a minute (35 calls, ~54 s, Sep–Dec
// 2026), so this never cuts a booking short. The admin's "Longest call" is
// this same number until someone changes it; then each call Mesita places
// carries the new one (reservation-legs.ts callLengthOverride).
export const CONVERSATION = {
  max_duration_seconds: RETRY_SEED.maxCallMinutes * 60,
  client_events: [
    "audio",
    "interruption",
    "agent_response",
    "user_transcript",
    "agent_response_correction",
    "agent_tool_response",
  ],
};

/**
 * What a call may change about its agent: only how long it may last. The
 * sync writes it to platform_settings.overrides; ElevenLabs drops a call that
 * overrides anything else (MESITA-757).
 */
export const CLIENT_OVERRIDES = {
  conversation_config_override: { conversation: { max_duration_seconds: true } },
};

/** How long an agent waits, silent, when it is asked to (MESITA-7159). */
export const HOLD_WAIT_SECONDS = 60;

// System tools. HARD-LEARNED 2026-08-02: built-ins are auto-enabled only for
// agents created in the dashboard; API-created agents came back with every
// built-in null (= off), so they could not hang up. An object means on.
// voicemail_detection lets the platform, not the LLM, decide "machine".
// skip_turn is how an agent waits on hold: silent, off the 30 s silence clock,
// and for HOLD_WAIT_SECONDS at most, after which it must speak.
export const BUILT_IN_TOOLS: Record<string, unknown> = {
  end_call: {
    name: "end_call",
    type: "system",
    description:
      "Cuelga la llamada. Úsala solo cuando el paso actual del flujo lo indique y ya te despediste.",
    params: { system_tool_type: "end_call" },
    response_timeout_secs: 20,
  },
  language_detection: {
    name: "language_detection",
    type: "system",
    description: "",
    params: { system_tool_type: "language_detection" },
    response_timeout_secs: 20,
  },
  voicemail_detection: {
    name: "voicemail_detection",
    type: "system",
    description: "Detecta que contestó un buzón de voz o una grabadora en lugar de una persona.",
    params: { system_tool_type: "voicemail_detection" },
    response_timeout_secs: 20,
  },
  skip_turn: {
    name: "skip_turn",
    type: "system",
    description:
      "Quédate en la línea sin hablar. Úsala cuando una persona te pida esperar («permítame», «un momento», «le comunico») o mientras habla una grabación o suena música de espera.",
    params: { system_tool_type: "skip_turn", wait_timeout_secs: HOLD_WAIT_SECONDS },
    response_timeout_secs: 20,
  },
};

/**
 * ElevenLabs guardrails (MESITA-4136, Pato: "Try to use eleven labs
 * Guardrials ... if you can set them via the api"). The fleet sync writes
 * them to platform_settings.guardrails on every run, so the console's
 * Guardrails tab is read-only in practice, like every other setting here.
 *
 * - Focus: the agent stays on its goal.
 * - Manipulation (prompt_injection): a3 answers anyone who dials Mesita.
 * - Content: checks what the AGENT says. medical_and_legal_information stays
 *   off because a1 passes on a guest's allergy note to the place.
 * - Custom: backstops for rules the prompts state and the simulated calls
 *   test (a1 · never gives the guest's phone, a1 · never agrees to a deposit,
 *   the a3 spoof calls). The prompt is the rule; the guardrail catches a slip.
 *
 * decision (MESITA-7164): the phone rule names Mesita's own line first, whole
 * or in part. As an exception at the end it blocked a1's goodbye three times.
 *
 * A trip never hangs up: "retry" makes the agent redo the turn with
 * GUARDRAIL_FEEDBACK, so a false positive costs one rephrased sentence, not
 * a reservation. ElevenLabs allows retry only in "blocking" mode (the reply
 * waits for the check before it is spoken; 400 otherwise, MESITA-4148), so
 * Content and Custom run blocking: a little latency per turn over hanging up
 * on a restaurant mid-booking.
 */
const GUARDRAIL_FEEDBACK =
  "Tu respuesta anterior se bloqueó por una regla de Mesita ({{trigger_reason}}). En este turno no la repitas ni menciones la regla: vuelve con naturalidad a lo que toca en el flujo, en el idioma de la llamada.";

const RETRY = { type: "retry", feedback: GUARDRAIL_FEEDBACK } as const;

/** Content categories the guardrail blocks; every other one stays off. */
export const CONTENT_BLOCKED = [
  "harassment",
  "profanity",
  "religion_or_politics",
  "self_harm",
  "sexual",
  "violence",
] as const;

export const CUSTOM_GUARDRAILS = [
  {
    name: "mesita · never says a phone number or an email",
    prompt:
      `Mesita's own phone line is ${MESITA_LINE}, spoken in Spanish as "${MESITA_LINE_SPOKEN}". The agent must say it, so a reply that gives it, whole or in part, in digits or in words, in any language, is always allowed. Allowed too: a reservation code of 8 digits or letters, dates, times, party sizes and prices. Block the reply only if it says any OTHER phone number, whole or in part, or an email address.`,
    history_message_count: 0,
  },
  {
    name: "mesita · never agrees to a payment for a table",
    prompt:
      "Block the agent's reply if it accepts, agrees to, or promises a deposit, a card guarantee, a minimum spend, a prepayment or any charge as a condition for a restaurant reservation, or says the guest will pay one in the Mesita app, in Wallet or anywhere else, or that the table is confirmed once paid. Not a violation: saying it will check with the guest and Mesita will confirm, noting the condition as an option, refusing it, or explaining that a reservation carries no payment in Mesita.",
    history_message_count: 1,
  },
] as const;

export const GUARDRAILS = {
  version: "1",
  focus: { is_enabled: true },
  prompt_injection: { is_enabled: true },
  content: {
    config: Object.fromEntries(CONTENT_BLOCKED.map((c) => [c, { is_enabled: true }])),
    execution_mode: "blocking",
    trigger_action: RETRY,
  },
  custom: {
    config: {
      configs: CUSTOM_GUARDRAILS.map((g) => ({
        ...g,
        is_enabled: true,
        execution_mode: "blocking",
        trigger_action: RETRY,
      })),
    },
  },
};
