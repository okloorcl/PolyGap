/**
 * Rule-based analysis engine (fast, no API needed).
 * Used for list view quick scoring and as LLM fallback.
 */

const GAP_RULES = [
  // ── WHO dimension ──
  {
    dimension: 'Who',
    name: 'Actor Scope Mismatch',
    check(question, desc) {
      const countryPatterns = /\b(USA|US|China|Russia|Iran|Israel|Ukraine|North Korea|UK|France|Germany|Japan|India|Turkey|Saudi)\b/gi;
      const govPatterns = /\b(government|administration|official|president|prime minister|minister|department|agency|military|armed forces|Pentagon|White House|Kremlin)\b/gi;
      if (countryPatterns.test(question) && govPatterns.test(desc)) {
        return { severity: 'high', detail: 'Title references a nation, but resolution ties to a specific government entity or official. Non-state actors, proxy forces, or splinter groups may not count.' };
      }
      return null;
    },
  },
  {
    dimension: 'Who',
    name: 'Vague Actor Reference',
    check(question, desc) {
      const vaguePatterns = /\b(they|them|their|people|group|organization|country|nation|party|side|faction|authority)\b/gi;
      const hasDefinition = /\b(defined as|means|refers to|shall mean|includes|consists of)\b/gi.test(desc);
      if (vaguePatterns.test(question) && !hasDefinition) {
        return { severity: 'medium', detail: 'Question uses vague actor references without explicit definition in the resolution criteria.' };
      }
      return null;
    },
  },

  // ── WHAT dimension ──
  {
    dimension: 'What',
    name: 'Action-Method Mismatch',
    check(question, desc) {
      const broadActions = [
        { pattern: /\b(attack|strike|invade|war|conflict)\b/gi, specific: /\b(physical|kinetic|military force|ground troops|airstrike|missile|bomb)\b/gi },
        { pattern: /\b(agreement|deal|ceasefire|peace|treaty)\b/gi, specific: /\b(signed|written|formal|official|legally binding|ratified)\b/gi },
        { pattern: /\b(ban|restrict|block|prohibit)\b/gi, specific: /\b(legislation|law|executive order|regulation)\b/gi },
      ];
      for (const { pattern, specific } of broadActions) {
        if (pattern.test(question) && specific.test(desc)) {
          return { severity: 'high', detail: 'Title implies a broad action, but resolution requires a specific method. Cyber attacks, economic warfare, unofficial agreements, or verbal declarations may not qualify.' };
        }
      }
      return null;
    },
  },
  {
    dimension: 'What',
    name: 'Missing Cyber/Digital Clause',
    check(question, desc) {
      const conflictWords = /\b(attack|war|conflict|strike|invade|military|ceasefire|peace)\b/gi;
      const cyberMention = /\b(cyber|digital|online|hack|electronic|information warfare|network)\b/gi;
      if (conflictWords.test(question) && !cyberMention.test(desc)) {
        return { severity: 'medium', detail: 'Market involves conflict but criteria don\'t address cyber warfare, digital attacks, or hybrid warfare.' };
      }
      return null;
    },
  },
  {
    dimension: 'What',
    name: 'Unilateral vs Mutual Gap',
    check(question, desc) {
      const mutualWords = /\b(agreement|deal|ceasefire|peace|truce|settlement|negotiate)\b/gi;
      const unilateralWords = /\b(unilateral|one.side|announce|declare|offer)\b/gi;
      if (mutualWords.test(question) && !unilateralWords.test(desc)) {
        return { severity: 'medium', detail: 'Question implies mutual agreement, but criteria may not explicitly exclude unilateral declarations.' };
      }
      return null;
    },
  },
  {
    dimension: 'What',
    name: 'Numerical Threshold Ambiguity',
    check(question, desc) {
      const numberRef = /\b(\d+%|\d+ (?:million|billion|trillion|thousand)|above \d|below \d|at least \d|more than \d)\b/gi;
      const measurementSource = /\b(measured by|according to|as reported by|data from|source for|based on (?:data|figures|statistics|report))\b/gi;
      if (numberRef.test(question) && !measurementSource.test(desc)) {
        return { severity: 'medium', detail: 'Market involves numerical thresholds but doesn\'t specify the authoritative data source.' };
      }
      return null;
    },
  },
  {
    dimension: 'What',
    name: 'Insufficient Resolution Criteria',
    check(question, desc) {
      if (desc.length < 100 && question.length > 10) {
        return { severity: 'high', detail: `Resolution criteria are only ${desc.length} characters — insufficient to cover edge cases.` };
      }
      return null;
    },
  },

  // ── WHEN dimension ──
  {
    dimension: 'When',
    name: 'Timezone Ambiguity',
    check(question, desc) {
      const timeWords = /\b(by|before|after|until|deadline|end of|midnight|january|february|march|april|may|june|july|august|september|october|november|december)\b/gi;
      const tzWords = /\b(ET|UTC|GMT|EST|EDT|PST|PDT|timezone|time zone|eastern|pacific|central)\b/gi;
      if (timeWords.test(question) && !tzWords.test(desc)) {
        return { severity: 'medium', detail: 'Time-sensitive market without explicit timezone for deadline.' };
      }
      return null;
    },
  },
  {
    dimension: 'When',
    name: 'Agreement vs Effectiveness Gap',
    check(question, desc) {
      const dealWords = /\b(agreement|deal|treaty|ceasefire|peace)\b/gi;
      const effectWords = /\b(implement|enforce|effective|take effect|come into force|operational|execution)\b/gi;
      if (dealWords.test(question) && !effectWords.test(desc)) {
        return { severity: 'high', detail: 'Doesn\'t distinguish between "signing" a deal and the deal "taking effect."' };
      }
      return null;
    },
  },
  {
    dimension: 'When',
    name: 'Temporary vs Permanent Gap',
    check(question, desc) {
      const durationWords = /\b(last|duration|minimum|at least|sustained|ongoing|permanent|temporary)\b/gi;
      const eventWords = /\b(ceasefire|peace|truce|agreement|hold|control|power)\b/gi;
      if (eventWords.test(question) && !durationWords.test(desc)) {
        return { severity: 'medium', detail: 'Doesn\'t specify minimum duration. A ceasefire lasting 1 hour would technically qualify.' };
      }
      return null;
    },
  },

  // ── WHERE dimension ──
  {
    dimension: 'Where',
    name: 'Geographic Scope Gap',
    check(question, desc) {
      const geoWords = /\b(territory|border|region|area|zone|land|city|capital|embassy|base)\b/gi;
      const boundaryWords = /\b(within|inside|outside|boundaries|territorial waters|airspace|exclusive economic zone|EEZ|soil)\b/gi;
      if (geoWords.test(question) && !boundaryWords.test(desc)) {
        return { severity: 'medium', detail: 'Involves geographic concepts without clear boundaries (territorial waters, airspace, etc.).' };
      }
      return null;
    },
  },

  // ── PATTERN: Authority Deadlock ──
  {
    dimension: 'Pattern',
    name: 'Authority Deadlock',
    check(question, desc) {
      const singleSource = /\b(official (?:website|statement|announcement|source)|specifically named|only from|exclusively|sole (?:source|authority)|\.gov|whitehouse\.gov|kremlin\.ru)\b/gi;
      if (singleSource.test(desc)) {
        return { severity: 'critical', detail: 'Resolution depends on a single authoritative source that could become unavailable.' };
      }
      return null;
    },
  },

  // ── PATTERN: Identity Paradox ──
  {
    dimension: 'Pattern',
    name: 'Identity Paradox',
    check(question, desc) {
      const personOrg = /\b(Musk|Trump|Biden|Putin|Zelensky|Xi|Kim Jong|Netanyahu|Gates|Bezos|Zuckerberg)\b/gi;
      const identityGuard = /\b(or (?:their|its) successor|renamed|reorganized|restructured|acquired by|merged|successor entity)\b/gi;
      if (personOrg.test(question) && !identityGuard.test(desc)) {
        return { severity: 'high', detail: 'References a specific person/org — proxy, shell entity, rename, or restructure creates ambiguity.' };
      }
      return null;
    },
  },

  // ── PATTERN: Consensus Ambiguity ──
  {
    dimension: 'Pattern',
    name: 'Consensus Ambiguity',
    check(question, desc) {
      const consensusPhrase = /\b(credible (?:media|news|reporting|source)s?|media (?:consensus|report(?:ing|s))|news (?:consensus|report)|general consensus|widely reported)\b/gi;
      const definitionOfCredible = /\b(for purposes of this market|for this market|will be considered credible|credible source (?:is|means|includes)|defined as credible)\b/gi;
      if (consensusPhrase.test(desc) && !definitionOfCredible.test(desc)) {
        return { severity: 'critical', detail: 'Relies on "credible media" without defining which sources count. Divergent narratives will create disputes.' };
      }
      return null;
    },
  },
];

/**
 * Fast rule-based analysis (no API call)
 */
function analyzeRuleBased(market) {
  const question = market.question || '';
  const description = market.description || '';

  const gaps = [];
  for (const rule of GAP_RULES) {
    const result = rule.check(question, description);
    if (result) {
      gaps.push({
        dimension: rule.dimension,
        ruleName: rule.name,
        severity: result.severity,
        detail: result.detail,
      });
    }
  }

  const severityWeights = { critical: 25, high: 15, medium: 8, low: 3 };
  let rawScore = gaps.reduce((s, g) => s + (severityWeights[g.severity] || 5), 0);
  const riskScore = Math.min(100, rawScore);

  let riskLevel;
  if (riskScore >= 60) riskLevel = 'critical';
  else if (riskScore >= 35) riskLevel = 'high';
  else if (riskScore >= 15) riskLevel = 'medium';
  else riskLevel = 'low';

  return {
    gaps,
    riskScore,
    riskLevel,
    gapCount: gaps.length,
    resolutionSource: extractResolutionSource(description),
    criticalCount: gaps.filter(g => g.severity === 'critical').length,
    highCount: gaps.filter(g => g.severity === 'high').length,
    mediumCount: gaps.filter(g => g.severity === 'medium').length,
    dimensions: [...new Set(gaps.map(g => g.dimension))],
    source: 'rules',
  };
}

function extractResolutionSource(description) {
  const patterns = [
    /(?:resolution|resolving|resolve)[\s]+(?:source|based on|will be based on|will rely on)[\s:]+([^.]+\n?)/i,
    /(?:this market|the outcome)[\s]+(?:will resolve|resolves)[\s]+(?:based on|according to|in accordance with)[\s:]+([^.]+)/i,
    /(?:source[\s:]*(?:for resolution|for determining|of truth))[\s:]+([^.]+)/i,
  ];
  for (const p of patterns) {
    const match = description.match(p);
    if (match) return match[1].trim();
  }
  return null;
}

module.exports = { analyzeRuleBased, extractResolutionSource, GAP_RULES };
