/**
 * Edge Case Generator
 *
 * Given a market and its gap analysis, generates "What if... but..." scenarios
 * that stress-test the resolution criteria.
 */

const SCENARIO_TEMPLATES = [
  // ── Authority Deadlock scenarios ──
  {
    triggerDimension: 'Pattern',
    triggerRule: 'Authority Deadlock',
    category: 'authority',
    scenarios: [
      {
        type: 'Yes_bias',
        template: (q) => `What if the event clearly happens (matching "${q}"), but the designated official source is hacked and taken offline during the critical window — leaving no "official" record?`,
      },
      {
        type: 'No_bias',
        template: (q) => `What if the official source issues a statement confirming the event, but later retracts it due to "premature release" — which version counts?`,
      },
    ],
  },
  // ── Identity Paradox scenarios ──
  {
    triggerDimension: 'Pattern',
    triggerRule: 'Identity Paradox',
    category: 'identity',
    scenarios: [
      {
        type: 'Yes_bias',
        template: (q) => `What if the named entity accomplishes the outcome through a newly created subsidiary, shell company, or successor organization that technically "owns" the action?`,
      },
      {
        type: 'No_bias',
        template: (q) => `What if the named person/entity publicly renounces their identity or role, then carries out the action under a different official capacity?`,
      },
    ],
  },
  // ── Consensus Ambiguity scenarios ──
  {
    triggerDimension: 'Pattern',
    triggerRule: 'Consensus Ambiguity',
    category: 'consensus',
    scenarios: [
      {
        type: 'Yes_bias',
        template: (q) => `What if left-leaning media universally report the event happened, but right-leaning media deny it — and the market has no defined list of which sources count?`,
      },
      {
        type: 'No_bias',
        template: (q) => `What if international media confirm the event, but no US-based outlet reports on it — does "credible media consensus" require Western sources?`,
      },
    ],
  },
  // ── Actor Scope scenarios ──
  {
    triggerDimension: 'Who',
    triggerRule: 'Actor Scope Mismatch',
    category: 'actor',
    scenarios: [
      {
        type: 'Yes_bias',
        template: (q) => `What if a non-state actor, proxy militia, or private military company carries out the action in question — but the title names the country, not the proxy?`,
      },
      {
        type: 'No_bias',
        template: (q) => `What if the government explicitly denies ordering an action, but overwhelming evidence shows they covertly authorized it?`,
      },
    ],
  },
  // ── Action-Method scenarios ──
  {
    triggerDimension: 'What',
    triggerRule: 'Action-Method Mismatch',
    category: 'method',
    scenarios: [
      {
        type: 'Yes_bias',
        template: (q) => `What if the outcome is achieved through a novel method not mentioned in the criteria (e.g., cyber operation instead of physical, economic pressure instead of military)?`,
      },
      {
        type: 'No_bias',
        template: (q) => `What if the specific method mentioned in criteria occurs, but fails to achieve the stated outcome — does the attempt count?`,
      },
    ],
  },
  // ── Time gap scenarios ──
  {
    triggerDimension: 'When',
    triggerRule: 'Agreement vs Effectiveness Gap',
    category: 'time',
    scenarios: [
      {
        type: 'Yes_bias',
        template: (q) => `What if parties announce an agreement verbally on deadline day, but formal signing happens after midnight UTC — which timezone determines "on time"?`,
      },
      {
        type: 'No_bias',
        template: (q) => `What if a deal is signed before the deadline but includes a clause that it doesn't take effect for 30 days — does signing count, or implementation?`,
      },
    ],
  },
  // ── Duration scenarios ──
  {
    triggerDimension: 'When',
    triggerRule: 'Temporary vs Permanent Gap',
    category: 'duration',
    scenarios: [
      {
        type: 'Yes_bias',
        template: (q) => `What if the event (ceasefire/agreement/control) holds for exactly 1 hour before collapsing — does that technically count as having occurred?`,
      },
      {
        type: 'No_bias',
        template: (q) => `What if the event is ongoing and stable at the deadline, but collapses 2 days later — is it judged at deadline or retroactively?`,
      },
    ],
  },
  // ── Geographic scenarios ──
  {
    triggerDimension: 'Where',
    triggerRule: 'Geographic Scope Gap',
    category: 'geography',
    scenarios: [
      {
        type: 'Yes_bias',
        template: (q) => `What if the event occurs in a disputed territory, embassy compound, or international waters — does it count as happening "in" the country?`,
      },
      {
        type: 'No_bias',
        template: (q) => `What if military action occurs from a neighboring country's territory against the target — does cross-border action satisfy the geographic criteria?`,
      },
    ],
  },
  // ── Generic short-description scenario ──
  {
    triggerDimension: 'What',
    triggerRule: 'Insufficient Resolution Criteria',
    category: 'vague',
    scenarios: [
      {
        type: 'Yes_bias',
        template: (q) => `What if the resolution criteria are so sparse that virtually any interpretation could be argued — making the outcome dependent entirely on the resolver's subjective judgment?`,
      },
      {
        type: 'No_bias',
        template: (q) => `What if a reasonable person would say the event happened, but the minimal criteria can be interpreted to require additional unspecified conditions?`,
      },
    ],
  },
];

/**
 * Generate edge case scenarios for a market based on its gap analysis
 */
function generateEdgeCases(market, analysis) {
  const cases = [];
  const matchedRules = new Set(analysis.gaps.map(g => `${g.dimension}|${g.ruleName}`));

  for (const template of SCENARIO_TEMPLATES) {
    const key = `${template.triggerDimension}|${template.triggerRule}`;
    if (!matchedRules.has(key)) continue;

    for (const scenario of template.scenarios) {
      cases.push({
        category: template.category,
        type: scenario.type,
        description: scenario.template(market.question),
        relatedGap: template.triggerRule,
      });
    }
  }

  // If no specific scenarios matched, generate a generic one
  if (cases.length === 0 && analysis.gapCount > 0) {
    cases.push({
      category: 'generic',
      type: 'Yes_bias',
      description: `The resolution criteria have identifiable gaps. A scenario could plausibly occur where the intuitive outcome conflicts with the literal reading of the rules.`,
      relatedGap: analysis.gaps[0]?.ruleName || 'General',
    });
  }

  return cases;
}

module.exports = { generateEdgeCases };
