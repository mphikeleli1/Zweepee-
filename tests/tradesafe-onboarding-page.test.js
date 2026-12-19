import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTradeSafeOnboardingPage } from '../src/commerce/tradesafeOnboardingPage.js';

const token='a'.repeat(64);
const nonce='b'.repeat(24);

test('TradeSafe buyer onboarding asks for identity details but no payout account', () => {
  const html=renderTradeSafeOnboardingPage({token,role:'BUYER',sellerType:'INDIVIDUAL',nonce});
  assert.match(html,/idNumber/);
  assert.match(html,/idType/);
  assert.doesNotMatch(html,/accountNumber/);
  assert.match(html,/mrAI stores only the TradeSafe token reference/);
  assert.match(html,/no-referrer/);
  assert.doesNotMatch(html,/https?:\/\/[^'"]+<script/i);
});

test('TradeSafe individual seller onboarding includes payout details', () => {
  const html=renderTradeSafeOnboardingPage({token,role:'SELLER',sellerType:'INDIVIDUAL',nonce});
  assert.match(html,/Seller payout details/);
  assert.match(html,/accountNumber/);
  assert.match(html,/accountType/);
  assert.doesNotMatch(html,/Company registration number/);
});

test('TradeSafe business seller onboarding includes declared business details and payout details', () => {
  const html=renderTradeSafeOnboardingPage({token,role:'SELLER',sellerType:'BUSINESS',nonce});
  assert.match(html,/Registered legal name/);
  assert.match(html,/Company registration number/);
  assert.match(html,/Seller payout details/);
  assert.match(html,/TradeSafe setup/);
});

test('TradeSafe onboarding page rejects invalid tokens and roles', () => {
  assert.throws(()=>renderTradeSafeOnboardingPage({token:'bad',role:'BUYER',nonce}));
  assert.throws(()=>renderTradeSafeOnboardingPage({token,role:'ADMIN',nonce}));
});
