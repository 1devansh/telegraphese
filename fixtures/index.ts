// Typed list of bundled samples for the UI (static JSON imports, no fs).
import type { SampleFixture } from "../lib/types";
import agentTools from "./samples/agent-tools.json";
import kiroSteering from "./samples/kiro-steering.json";
import politeEmail from "./samples/polite-email.json";
import ragAnswer from "./samples/rag-answer.json";
import styleGuide from "./samples/style-guide.json";
import supportBot from "./samples/support-bot.json";

export const SAMPLES: SampleFixture[] = [kiroSteering, supportBot, agentTools, styleGuide, ragAnswer, politeEmail] as SampleFixture[];
