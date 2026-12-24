import AttestClient, {
  AttestError,
  type AttestMockVerdict,
} from '@attest-toolkit/native';
import React, {useCallback, useState} from 'react';
import {
  Button,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {describeAttestError} from './src/attestErrors';
import {appConfig} from './src/config';
import {createDemoRequests, type DemoResult} from './src/demoRequests';
import {runWireCheck} from './src/wireCheck';

const MOCK_VERDICTS: AttestMockVerdict[] = [
  'trusted',
  'unrecognized-app',
  'untrusted',
  'key-unknown',
];

export default function App() {
  const [amount, setAmount] = useState('10');
  const [mockIndex, setMockIndex] = useState(0);
  const [log, setLog] = useState<string>('');
  const [body, setBody] = useState<string>('');
  const addLog = (line: string) => setLog(l => `${l}\n${line}`);

  const setup = useCallback(async () => {
    try {
      await AttestClient.configure({
        baseUrl: appConfig.apiUrl,
        mode: appConfig.mode,
        androidCloudProjectNumber: appConfig.androidCloudProjectNumber,
        ...(appConfig.mode === 'mock'
          ? {mockVerdict: MOCK_VERDICTS[mockIndex]}
          : {}),
      });
      await AttestClient.attest();
      addLog(
        `Configured (${appConfig.apiUrl}, ${appConfig.mode}) and attested.`,
      );
    } catch (e) {
      if (e instanceof AttestError) {
        addLog(`Setup failed [${e.code}]: ${e.message}`);
      } else {
        addLog(`Setup failed: ${String(e)}`);
      }
    }
  }, [mockIndex]);

  const send = useCallback(
    () =>
      AttestClient.attestFetch(`${appConfig.apiUrl}/transfer`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({amount: Number(amount)}),
      }),
    [amount],
  );

  const transfer = useCallback(async () => {
    try {
      const res = await send();
      setBody(JSON.stringify(await res.json(), null, 2));
      addLog(`Transfer HTTP ${res.status}`);
    } catch (e) {
      if (e instanceof AttestError) {
        const {action, message} = describeAttestError(e.code);
        addLog(`Transfer failed [${e.code}] action=${action}: ${message}`);
      } else {
        addLog(`Transfer failed: ${String(e)}`);
      }
    }
  }, [send]);

  const demo = useCallback(
    async (name: string, run: () => Promise<DemoResult>) => {
      try {
        const {status, body: text} = await run();
        setBody(text);
        addLog(`${name} HTTP ${status}`);
      } catch (e) {
        addLog(`${name} failed: ${String(e)}`);
      }
    },
    [],
  );

  // D2: proves RN fetch sends the exact path and bytes that were signed. Dev builds only.
  const wireCheck = useCallback(async () => {
    const {ok, failures} = await runWireCheck({
      attestFetch: (input, init) => AttestClient.attestFetch(input, init),
      baseUrl: appConfig.apiUrl,
    });
    addLog(
      ok ? 'Wire check OK (2/2)' : `Wire check FAILED: ${failures.join('; ')}`,
    );
  }, []);

  // Built per press so the demo always uses the current config; dev builds only.
  const demoRequests = () =>
    createDemoRequests({
      signRequest: req => AttestClient.signRequest(req),
      fetch,
      baseUrl: appConfig.apiUrl,
    });

  return (
    <SafeAreaView style={styles.root}>
      <Text style={styles.title}>Attest Bank (host demo)</Text>
      <Text style={styles.hint}>API: {appConfig.apiUrl}</Text>
      <TextInput
        style={styles.input}
        value={amount}
        onChangeText={setAmount}
        keyboardType="numeric"
        placeholder="Amount"
      />
      <View style={styles.row}>
        <Button title="Setup attest" onPress={setup} />
        <Button title="Send transfer" onPress={transfer} />
      </View>
      {__DEV__ && (
        <View style={styles.row}>
          <Button title="Wire check" onPress={wireCheck} />
          <Button
            title="Tamper body"
            onPress={() => demo('Tamper', () => demoRequests().tamper())}
          />
          <Button
            title="Replay request"
            onPress={() => demo('Replay', () => demoRequests().replay())}
          />
          <Button
            title="Send unverified"
            onPress={() =>
              demo('Unverified', () => demoRequests().unverified())
            }
          />
        </View>
      )}
      {__DEV__ && appConfig.mode === 'mock' && (
        <Button
          title={`Mock verdict: ${MOCK_VERDICTS[mockIndex]}`}
          onPress={() => setMockIndex(i => (i + 1) % MOCK_VERDICTS.length)}
        />
      )}
      <Text style={styles.section}>Response body</Text>
      <ScrollView style={styles.panel}>
        <Text style={styles.mono}>{body || 'No response yet'}</Text>
      </ScrollView>
      <Text style={styles.section}>Event log</Text>
      <ScrollView style={styles.panel}>
        <Text style={styles.mono}>{log}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, padding: 16, gap: 8},
  title: {fontSize: 22, fontWeight: '700'},
  hint: {fontSize: 12, color: '#555'},
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    padding: 12,
  },
  row: {flexDirection: 'row', justifyContent: 'space-around'},
  section: {fontWeight: '600', marginTop: 8},
  panel: {
    flex: 1,
    backgroundColor: '#f4f4f4',
    borderRadius: 8,
    padding: 8,
  },
  mono: {fontFamily: 'Menlo', fontSize: 12},
});
