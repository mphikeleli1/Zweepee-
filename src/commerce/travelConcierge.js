const CITIES = [
  { names: ['johannesburg', 'jhb', 'joburg'], code: 'JNB', label: 'Johannesburg' },
  { names: ['durban', 'dbn'], code: 'DUR', label: 'Durban' },
  { names: ['cape town', 'cpt'], code: 'CPT', label: 'Cape Town' },
  { names: ['pretoria', 'pta'], code: 'PRY', label: 'Pretoria' },
  { names: ['gqeberha', 'port elizabeth', 'pe'], code: 'PLZ', label: 'Gqeberha' },
  { names: ['bloemfontein'], code: 'BFN', label: 'Bloemfontein' },
  { names: ['east london'], code: 'ELS', label: 'East London' },
  { names: ['nelspruit', 'mbombela'], code: 'MQP', label: 'Mbombela' }
];

function cityIn(text) {
  const lower = String(text || '').toLowerCase();
  return CITIES.find(city => city.names.some(name => lower.includes(name))) || null;
}

function exactDates(text) {
  const matches = String(text || '').match(/\b(?:20\d{2}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]20\d{2})\b/g) || [];
  return matches.map(value => {
    if (/^20\d{2}-/.test(value)) return value;
    const [a,b,y] = value.split(/[/-]/);
    return `${y}-${b.padStart(2,'0')}-${a.padStart(2,'0')}`;
  });
}

export function isTravelBundleRequest(text, active = false) {
  const lower = String(text || '').toLowerCase();
  if (active) return true;
  return /(hotel|accommodation|guesthouse)/.test(lower) &&
    /(flight|fly|air ticket)/.test(lower) &&
    /(rental car|car hire|rent a car|hire a car)/.test(lower);
}

export function updateTravelRequest(previous, text) {
  const raw = String(text || '').trim();
  const request = { ...(previous || {}), originalRequest: previous?.originalRequest || raw };
  const lower = raw.toLowerCase();
  const cities = CITIES.filter(city => city.names.some(name => lower.includes(name)));
  if (cities.length >= 2 && /(to|from|flight|fly|durban|johannesburg)/.test(lower)) {
    const fromMatch = lower.match(/(?:from|depart(?:ing)?\s+in)\s+(johannesburg|jhb|joburg|durban|dbn|cape town|cpt|pretoria|pta)/i);
    const toMatch = lower.match(/\bto\s+(johannesburg|jhb|joburg|durban|dbn|cape town|cpt|pretoria|pta)\b/i);
    if (fromMatch) request.flightOrigin = cityIn(fromMatch[1])?.label;
    if (toMatch) request.flightDestination = cityIn(toMatch[1])?.label;
    if (!request.flightOrigin && !request.flightDestination && cities.length >= 2) {
      request.flightOrigin = cities[0].label;
      request.flightDestination = cities[1].label;
    }
  }
  const hotelMatch = lower.match(/(?:hotel|accommodation|guesthouse)(?:\s+in)?\s+(johannesburg|jhb|joburg|durban|dbn|cape town|cpt|pretoria|pta)/i);
  if (hotelMatch) request.hotelCity = cityIn(hotelMatch[1])?.label;
  if (lower.includes('walking distance') || lower.includes('walkable') || lower.includes('mall')) request.hotelWalkableToMall = true;\n  if (/(safe|safest|secure|security)/.test(lower)) request.hotelSafetyPriority = true;
  const budget = raw.match(/\br\s?([\d,]+(?:\.\d{1,2})?)\b/i);
  if (budget) request.budgetZar = Number(budget[1].replace(/,/g, ''));
  const dates = exactDates(raw);
  if (dates.length >= 1 && !request.flightDate) request.flightDate = dates[0];
  if (dates.length >= 2) {
    request.hotelCheckIn = dates[1] || dates[0];
    request.hotelCheckOut = dates[2] || dates[1];
  }
  if (dates.length >= 3) {
    request.carPickupDate = dates[2];
    request.carDropoffDate = dates[3] || dates[2];
  }
  const passengerMatch = lower.match(/\b(\d+)\s+(?:adult\s+)?passengers?\b/);
  if (passengerMatch) request.passengers = Number(passengerMatch[1]);
  if (lower.includes('one passenger') || lower.includes('just me') || lower.includes('for myself')) request.passengers = 1;
  return request;
}

export function nextTravelQuestion(request) {
  if (!request.hotelCity) return 'Which city must the hotel be in?';
  if (!request.flightOrigin) return 'Which city are you flying from?';
  if (!request.flightDestination) return 'Which city are you flying to?';
  if (!request.flightDate) return 'What is the exact calendar date of your flight? Please use YYYY-MM-DD.';
  if (!request.hotelCheckIn || !request.hotelCheckOut) return 'What are your hotel check-in and check-out dates? Please give both as YYYY-MM-DD.';
  if (!request.carPickupDate || !request.carDropoffDate) return 'What are the exact car collection and return dates? Please use YYYY-MM-DD.';
  if (!request.budgetZar) return 'What is your total budget in rand for the hotel, flight and rental car?';
  if (!request.passengers) return 'How many people are flying?';
  return null;
}

export function renderTravelIntake(request, question) {
  const summary = [
    request.hotelCity && `🏨 Hotel: ${request.hotelCity}${request.hotelWalkableToMall ? ' (walking distance to a mall)' : ''}`,
    request.flightOrigin && request.flightDestination && `✈️ Flight: ${request.flightOrigin} → ${request.flightDestination}`,
    request.flightDate && `📅 Flight date: ${request.flightDate}`,
    request.hotelCheckIn && request.hotelCheckOut && `🛏️ Hotel: ${request.hotelCheckIn} to ${request.hotelCheckOut}`,
    request.carPickupDate && request.carDropoffDate && `🚗 Car: ${request.carPickupDate} to ${request.carDropoffDate}`,
    request.budgetZar && `💰 Total budget: R${request.budgetZar.toLocaleString('en-ZA')}`,
    request.passengers && `👥 Passengers: ${request.passengers}`
  ].filter(Boolean);
  return `🧳 *mrAI Travel Concierge*\n\n${summary.length ? summary.join('\n') + '\n\n' : ''}${question ? `${question}\n\nI’ll compare options against your total budget. I will only present live, verified prices and availability. Nothing has been booked or paid.` : 'I have the trip details. I’ll now check which live supplier connections are available. I will not invent prices or confirmations.'}`;
}
