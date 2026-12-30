import { rewriteInvitationLink } from '../utils/invitationDeepLink';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
    return rewriteInvitationLink(path);
}
