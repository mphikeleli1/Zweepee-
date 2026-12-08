/**
 * Superior AI Job Matching & Proactive Candidate Placement Engine
 *
 * Features:
 * 1. Proximity Radius Matching (GPS Lat/Lng & Suburb - Prioritizes < 5km to minimize worker commute costs)
 * 2. Multi-Factor Qualification Scoring (Matric, Driver's License, Language, Experience, Reference Rating, Police Clearance)
 * 3. Proactive Candidate Push: Auto-registers candidate profile from ATS CV / Employment Pack into myAI Recruitment Pool
 * 4. Interactive WhatsApp Candidate Profile Cards with Verified Badges & 1-Tap Interview Scheduling
 */

import { SAJobAggregator } from './jobAggregator.js';

export class SuperiorJobMatchingEngine {
  constructor() {
    this.candidatePool = new Map();
    this.jobAggregator = new SAJobAggregator();
  }

  // Candidates enter this pool only when an explicit, real registration flow
  // supplies their details. Never preload fictional people or qualifications.
  registerCandidate(candidateData = {}) {
    const fullName = String(candidateData.fullName || '').trim();
    const role = String(candidateData.role || '').trim();
    const suburb = String(candidateData.suburb || '').trim();
    if (!fullName || !role || !suburb) {
      return { success: false, status: 'REJECTED', message: 'A real candidate name, target role and location are required.' };
    }
    const candidateId = candidateData.candidateId || `cand_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const record = {
      candidateId,
      fullName,
      phone: String(candidateData.phone || ''),
      role,
      suburb,
      location: candidateData.location && Number.isFinite(candidateData.location.lat) && Number.isFinite(candidateData.location.lng)
        ? { lat: candidateData.location.lat, lng: candidateData.location.lng }
        : null,
      qualifications: Array.isArray(candidateData.qualifications) ? candidateData.qualifications.filter(v => typeof v === 'string' && v.trim()) : [],
      languages: Array.isArray(candidateData.languages) ? candidateData.languages.filter(v => typeof v === 'string' && v.trim()) : [],
      experienceYears: Number.isFinite(candidateData.experienceYears) && candidateData.experienceYears >= 0 ? candidateData.experienceYears : null,
      hasPoliceClearance: candidateData.hasPoliceClearance === true,
      policeClearanceVerified: candidateData.policeClearanceVerified === true,
      referenceRatingStars: Number.isFinite(candidateData.referenceRatingStars) ? Math.max(0, Math.min(5, candidateData.referenceRatingStars)) : null,
      salaryCents: Number.isFinite(candidateData.salaryCents) && candidateData.salaryCents >= 0 ? candidateData.salaryCents : null,
      registeredAt: Date.now()
    };
    this.candidatePool.set(candidateId, record);
    return { success: true, ...record };
  }

  /**
   * Unlocks Candidate Full Details & ATS CV for Employer upon placement fee authorization
   */
  unlockCandidateForEmployer() {
    return {
      success: false,
      status: 'DECLARED_GAP',
      message: 'Candidate contact unlocking is not enabled. Candidate consent, employer verification, an approved fee schedule and a live payment/escrow provider must be in place before contact details or placement payments can be released.'
    };
  }

  calculateDistanceKm(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth radius in km
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 10) / 10;
  }

  /**
   * 4-Level Matching Order:
   * Level 1: Intent Match (Job role / industry)
   * Level 2: Real-Life Constraints Match (Hours, shift willingness, days)
   * Level 3: Skills & Education Match (Qualifications, Driver License, PDP)
   * Level 4: Proximity Viability (< 5km Priority to minimize worker commute costs)
   */
  matchSuperiorCandidates({ jobRole, employerLocation, maxSalaryCents, requiredQualifications = [], maxDistanceKm = 15, constraints = {} }) {
    const roleQuery = (jobRole || '').toLowerCase().trim();
    const matches = [];

    for (const candidate of this.candidatePool.values()) {
      // LEVEL 1: INTENT MATCH
      const isRoleMatch = roleQuery === '' ||
        candidate.role.toLowerCase().includes(roleQuery) ||
        roleQuery.split(' ').some(word => word.length > 3 && candidate.role.toLowerCase().includes(word));

      if (!isRoleMatch) continue;

      // LEVEL 2: CONSTRAINTS MATCH (Salary cap, weekend/shift willingness)
      if (maxSalaryCents && candidate.salaryCents !== null && candidate.salaryCents > maxSalaryCents) continue;
      if (constraints.requireWeekends && candidate.workWeekends === false) continue;

      // LEVEL 3: SKILLS & EDUCATION MATCH
      if (requiredQualifications.length > 0) {
        const hasReqQuals = requiredQualifications.every(rq =>
          candidate.qualifications.some(cq => cq.toLowerCase().includes(rq.toLowerCase()))
        );
        if (!hasReqQuals) continue;
      }

      // LEVEL 4: PROXIMITY VIABILITY. Never infer a distance from suburb names.
      let distanceKm = null;
      if (employerLocation && Number.isFinite(employerLocation.lat) && Number.isFinite(employerLocation.lng) && candidate.location) {
        distanceKm = this.calculateDistanceKm(
          employerLocation.lat, employerLocation.lng,
          candidate.location.lat, candidate.location.lng
        );
      }
      if (distanceKm !== null && distanceKm > maxDistanceKm) continue;

      const proximityScore = distanceKm === null ? 0 : Math.max(0, 1 - (distanceKm / maxDistanceKm));
      const expScore = candidate.experienceYears === null ? 0 : Math.min(1, candidate.experienceYears / 5);
      const ratingScore = candidate.referenceRatingStars === null ? 0 : candidate.referenceRatingStars / 5.0;
      const clearanceBonus = candidate.policeClearanceVerified ? 0.1 : 0;
      const totalScore = Math.round(((proximityScore * 0.4) + (expScore * 0.25) + (ratingScore * 0.25) + clearanceBonus) * 100) / 100;

      // Mask candidate surname and phone number prior to employer unlock
      const firstNameOnly = candidate.fullName.split(' ')[0] || 'Candidate';
      const maskedCandidate = {
        ...candidate,
        fullName: `${firstNameOnly} [CONTACT MASKED UNTIL UNLOCK]`,
        phone: '[MASKED UNTIL UNLOCK]'
      };

      matches.push({
        candidate: maskedCandidate,
        realCandidateId: candidate.candidateId,
        distanceKm,
        matchScore: totalScore,
        proximityBadge: distanceKm === null ? '📍 Distance not available' : distanceKm <= 5.0 ? '📍 < 5km (Low Commute Cost)' : `📍 ${distanceKm}km away`,
        verifiedBadge: candidate.policeClearanceVerified ? '🛡️ Police clearance independently verified' : candidate.hasPoliceClearance ? 'ℹ️ Police clearance reported; verification pending' : 'ℹ️ No police-clearance verification recorded'
      });
    }

    matches.sort((a, b) => b.matchScore - a.matchScore);
    return matches;
  }
}
