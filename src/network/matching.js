import { NetworkDiscovery } from './discovery.js';
import { SuperiorJobMatchingEngine } from '../employment/jobMatching.js';

export class AgentMatchingEngine {
  constructor(discoveryService) {
    this.discovery = discoveryService || new NetworkDiscovery();
    this.jobEngine = new SuperiorJobMatchingEngine();
    this.outcomeHistory = new Map();
  }

  recordOutcome(matchId, outcome) {
    this.outcomeHistory.set(matchId, outcome);
  }

  getReputationScore(agentId) {
    let successCount = 0;
    let totalCount = 0;

    for (const [id, outcome] of this.outcomeHistory.entries()) {
      if (outcome.agentId === agentId) {
        totalCount++;
        if (outcome.success) successCount++;
      }
    }

    if (totalCount === 0) return 1.0;
    return successCount / totalCount;
  }

  matchMultiDimensional({ queryText, maxBudgetCents, userLocation, requiredVehicleClass, category, filters = {} }) {
    const q = (queryText || '').toLowerCase().trim();

    // Legacy travel bundles are not a connected agent-network inventory.
    // Never manufacture properties, hotels, cars, insurance or ticket offers.
    if (filters.vertical === 'BUNDLE' || q.includes('hotel') || q.includes('flight') || (q.includes('loan') && q.includes('car'))) {
      return { vertical: 'BUNDLE', matched: [], status: 'NO_VERIFIED_MATCHES' };
    }

    // 2. Jobs / Hiring Intents
    if (filters.vertical === 'JOBS' || q.includes('cashier') || q.includes('hire staff') || q.includes('hiring') || q.includes('recruit')) {
      const superiorMatches = this.jobEngine.matchSuperiorCandidates({
        jobRole: q,
        employerLocation: userLocation,
        maxSalaryCents: filters.maxSalaryCents
      });

      return {
        vertical: 'JOBS',
        matched: superiorMatches.map(m => ({
          agentId: m.candidate.candidateId,
          agentName: `${m.candidate.fullName} (${m.candidate.suburb})`,
          title: m.candidate.role,
          location: m.candidate.suburb,
          distanceKm: m.distanceKm,
          quantityAvailable: 1,
          salaryCents: m.candidate.salaryCents,
          qualifications: m.candidate.qualifications,
          reputationScore: m.matchScore,
          proximityBadge: m.proximityBadge,
          verifiedBadge: m.verifiedBadge
        }))
      };
    }

    // Property matching requires a real, current, verified property directory.
    if (filters.vertical === 'PROPERTY' || q.includes('bed') || q.includes('flat') || q.includes('apartment')) {
      return { vertical: 'PROPERTY', matched: [], status: 'NO_VERIFIED_MATCHES' };
    }

    // Travel inventory must come from a connected, live provider feed.
    if (filters.vertical === 'TRAVEL' || q.includes('bus ticket') || q.includes('bus') || q.includes('train')) {
      return { vertical: 'TRAVEL', matched: [], status: 'NO_VERIFIED_MATCHES' };
    }

    // 5. Default Commerce & Product Matching
    const standardMatches = this.match({
      queryText,
      maxBudgetCents,
      userLocation,
      requiredVehicleClass,
      category
    });

    return {
      vertical: 'COMMERCE',
      matched: standardMatches
    };
  }

  match({ queryText, maxBudgetCents, userLocation, requiredVehicleClass, category }) {
    const candidateAgents = this.discovery.discover({
      query: queryText,
      category,
      location: userLocation,
      maxDistanceKm: 30
    });

    const matchedResults = [];

    for (const agent of candidateAgents) {
      const items = agent.findItems(queryText);

      for (const item of items) {
        if (maxBudgetCents && item.priceCents > maxBudgetCents) {
          continue;
        }

        if (requiredVehicleClass && item.requiredVehicleClass) {
          if (item.requiredVehicleClass !== requiredVehicleClass) {
            continue;
          }
        }

        let distanceKm = 0;
        if (userLocation && agent.location) {
          distanceKm = this.discovery.calculateDistanceKm(
            userLocation.lat, userLocation.lng, agent.location.lat, agent.location.lng
          );
        }

        if (distanceKm > 30) {
          continue;
        }

        const reputation = this.getReputationScore(agent.id);
        const priceScore = maxBudgetCents ? 1 - (item.priceCents / maxBudgetCents) : 0.5;
        const distanceScore = Math.max(0, 1 - (distanceKm / 30));

        const score = (reputation * 0.4) + (priceScore * 0.3) + (distanceScore * 0.3);

        matchedResults.push({
          matchId: `mat_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          sellerAgent: agent,
          item,
          priceCents: item.priceCents,
          distanceKm,
          score,
          reputation,
          isAdPlacement: false
        });
      }
    }

    matchedResults.sort((a, b) => b.score - a.score);

    return matchedResults;
  }
}
