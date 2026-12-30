import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getSecureData } from '@/store';
import { API_BASE_URL } from '@/services/apiConfig';
import { guestInvitationUrl, invitationOrigin, resolveInvitationOwner, validInvitationKey } from '@/utils/invitationDeepLink';
import PlannerScreen, { type InvitationTarget } from './planner';

export default function InvitationLinkScreen() {
    const { invitationKey: key } = useLocalSearchParams<{ invitationKey?: string }>();
    const [target, setTarget] = useState<InvitationTarget | null>(null);
    const [message, setMessage] = useState('');
    const [guest, setGuest] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        let active = true;
        setTarget(null); setMessage(''); setGuest(false);
        if (!validInvitationKey(key)) { setMessage('This invitation link is incomplete.'); return; }
        const open = async () => {
            try {
                if (new URL(API_BASE_URL).origin !== invitationOrigin) throw new Error('This invitation belongs to the live WEncia service.');
                const token = await getSecureData('token');
                const owned = token ? await resolveInvitationOwner(key, token) : null;
                if (!active) return;
                if (owned) { setTarget(owned); return; }
                setGuest(true);
                setMessage('View your invitation in your browser.');
                await Linking.openURL(guestInvitationUrl(key));
            } catch (error) {
                if (active) setMessage(error instanceof Error ? error.message : 'Could not open the invitation.');
            }
        };
        void open();
        return () => { active = false; };
    }, [key, retry]);
    if (target && target.key === key) return <PlannerScreen key={target.key} invitationTarget={target} />;
    return <SafeAreaView style={styles.page}>
        <View style={styles.content}>
            {!message && <ActivityIndicator color="#780c60" />}
            <Text style={styles.title}>Invitation</Text>
            <Text style={styles.message}>{message || 'Opening your invitation…'}</Text>
            {!!message && validInvitationKey(key) && <Pressable style={styles.button} accessibilityRole="button"
                onPress={() => guest ? void Linking.openURL(guestInvitationUrl(key)).catch(() => setMessage('Could not open your browser. Try again.')) : setRetry(value => value + 1)}>
                <Text style={styles.buttonText}>{guest ? 'Open invitation' : 'Try again'}</Text>
            </Pressable>}
            <Pressable accessibilityRole="button" style={styles.back} onPress={() => {
                if (router.canGoBack()) router.back(); else router.replace('/');
            }}><Text style={styles.backText}>Back</Text></Pressable>
        </View>
    </SafeAreaView>;
}

const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: '#fff7fb' },
    content: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
    title: { fontSize: 22, fontWeight: '700', color: '#321528' },
    message: { color: '#665360', fontSize: 15, textAlign: 'center' },
    button: { backgroundColor: '#780c60', borderRadius: 12, paddingHorizontal: 24, paddingVertical: 13 },
    buttonText: { color: '#fff', fontWeight: '600' },
    back: { padding: 12 },
    backText: { color: '#780c60', fontWeight: '600' },
});
