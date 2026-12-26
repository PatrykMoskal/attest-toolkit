import 'react-native';
import React from 'react';
import {afterEach, describe, expect, it, jest} from '@jest/globals';
import renderer from 'react-test-renderer';
import App from '../App';
import {appConfig} from '../src/config';

// Not the developer's .env, which may select real mode.
jest.mock('../src/config', () => ({
  appConfig: {
    apiUrl: 'http://localhost:3001',
    mode: 'mock',
    androidCloudProjectNumber: '0',
  },
}));

const g = globalThis as unknown as {__DEV__: boolean};
const original = g.__DEV__;
afterEach(() => {
  g.__DEV__ = original;
  appConfig.mode = 'mock';
});

const titles = (dev: boolean) => {
  g.__DEV__ = dev;
  const tree = renderer.create(<App />);
  return tree.root
    .findAll(n => typeof n.props.title === 'string')
    .map(n => n.props.title as string);
};

describe('App demo controls', () => {
  it('shows the mock verdict button in dev only', () => {
    expect(titles(true)).toContain('Mock verdict: trusted');
    expect(titles(false).join()).not.toContain('Mock verdict');
  });

  it('hides the mock verdict button in real mode', () => {
    appConfig.mode = 'real';
    expect(titles(true).join()).not.toContain('Mock verdict');
  });

  it('shows tamper, replay and unverified in dev', () => {
    expect(titles(true)).toEqual(
      expect.arrayContaining([
        'Tamper body',
        'Replay request',
        'Send unverified',
      ]),
    );
  });

  it('hides them when __DEV__ is false', () => {
    const t = titles(false);
    expect(t).toEqual(
      expect.arrayContaining(['Setup attest', 'Send transfer']),
    );
    expect(t).not.toContain('Tamper body');
    expect(t).not.toContain('Replay request');
    expect(t).not.toContain('Send unverified');
  });
});
