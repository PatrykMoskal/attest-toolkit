import 'react-native';
import React from 'react';
import {afterEach, describe, expect, it} from '@jest/globals';
import renderer from 'react-test-renderer';
import App from '../App';

const g = globalThis as unknown as {__DEV__: boolean};
const original = g.__DEV__;
afterEach(() => {
  g.__DEV__ = original;
});

const titles = (dev: boolean) => {
  g.__DEV__ = dev;
  const tree = renderer.create(<App />);
  return tree.root
    .findAll(n => typeof n.props.title === 'string')
    .map(n => n.props.title as string);
};

describe('App demo controls', () => {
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
