// A short phone script for a lead marked "call": an introduction for the front desk,
// questions for whoever picks up after the transfer, and a closing. Facts about the
// user come only from their settings.
import type { Me } from "@/lib/me";

export type ScriptLead = {
  company: string;
  role: string | null;
  applied_on: Date | null;
  verdict_reason: string | null;
  notes: string | null;
};

export type CallScript = { intro: string; questions: string[]; closing: string; tip: string };


function when(d: Date | null): string {
  if (!d) return "recently";
  const date = new Date(d);
  return `on ${date.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}`;
}

export function callScript(l: ScriptLead, me: Me): CallScript {
  const pitch = `${/^[aeiou]/i.test(me.roleNoun) ? "an" : "a"} ${me.roleNoun}${me.city ? ` based in ${me.city}` : ""}`;
  const portfolio = me.portfolio?.replace(/^https?:\/\/(www\.)?|\/$/g, "");
  const materials = portfolio ? `resume and portfolio at ${portfolio}` : "resume";
  const role = l.role && l.role !== "(role unknown)" ? `the ${l.role} role` : `a ${me.roleNoun} role`;
  const staffing = /staffing/i.test(l.verdict_reason ?? "");

  if (staffing) {
    return {
      intro:
        `Hi, my name is ${me.name}, ${pitch}. I applied to ${role} with ${l.company} ${when(l.applied_on)}, ` +
        `and I'm hoping to speak with the recruiter working on it. Could you connect me, or tell me who handles that role?`,
      questions: [
        `Is ${role} still open, and has my application been reviewed yet?`,
        `Are you recruiting for any other ${me.roleNoun} roles, contract or full-time, that could be a fit?`,
        `What's the best way to stay in touch with you, so I hear about the next role that matches?`,
      ],
      closing:
        `Thank you for your time. I'll email you my ${materials} today so you have everything in one place.`,
      tip: "If the recruiter isn't in, ask for their name and email, or leave a short voicemail with your name, the role and your number.",
    };
  }

  return {
    intro:
      `Hi, my name is ${me.name}, ${pitch}. I applied for ${role} at ${l.company} ${when(l.applied_on)}, ` +
      `and I'm calling to ask about my application. Could you transfer me to someone in recruiting or HR, or on the hiring team?`,
    questions: [
      `Is ${role} still open, and where is the team in the hiring process?`,
      `Is there anything I can send that would help, like work samples or references?`,
      `Who would be the best person to follow up with, and what's the best way to reach them?`,
    ],
    closing:
      `Thank you so much for your time. I'll send a short follow-up email with my ${materials}, ` +
      `and I'd be glad to talk whenever it suits the team.`,
    tip: "If the front desk can't transfer you, ask for the name or email of the recruiter or HR contact for this role.",
  };
}
