import AttestClient, {AttestError} from 'attest-native';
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

export default function App() {
  const [amount, setAmount] = useState('10');
  const [log, setLog] = useState<string>('');
  const [body, setBody] = useState<string>('');
  const addLog = (line: string) => setLog(l => `${l}\n${line}`);

  const setup = useCallback(async () => {
    try {
      await AttestClient.configure({
        baseUrl: appConfig.apiUrl,
        mode: appConfig.mode,
        androidCloudProjectNumber: appConfig.androidCloudProjectNumber,
      });
      await AttestClient.attest();
      addLog(
        `Configured (${appConfig.apiUrl}, ${appConfig.mode}) and attested.`,
      );
    } catch (e) {
      addLog(`Setup failed: ${String(e)}`);
    }
  }, []);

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
      let res: Response;
      try {
        res = await send();
      } catch (e) {
        if (
          !(e instanceof AttestError) ||
          describeAttestError(e.code).action !== 'reset-key-and-retry'
        ) {
          throw e;
        }
        await AttestClient.resetKey();
        await AttestClient.attest();
        res = await send();
      }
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
