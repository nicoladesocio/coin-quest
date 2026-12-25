export type ThemeId = 'metal-slug' | 'puzzle-bobble' | 'tetris' | 'space-invaders' | 'pac-man';

export type User = {
  id: number;
  username: string;
  theme: ThemeId;
  createdAt?: string;
};

export type Player = User & {
  balance: number;
  collected: number;
  sent: number;
  received: number;
  net: number;
};

export type Room = {
  id: number;
  name: string;
  code: string;
  ownerId: number;
  createdAt: string;
  memberCount?: number;
  isMember?: boolean;
  myBalance?: number;
  bankBalance: number;
};

export type ActivityKind = 'coin' | 'transfer' | 'bank_deposit' | 'bank_withdrawal' | 'settlement';

export type Activity = {
  id: number;
  kind: ActivityKind;
  amount: number;
  count: number;
  createdAt: string;
  senderId: number | null;
  receiverId: number | null;
  senderName: string | null;
  receiverName: string | null;
};

export type LedgerEntry = {
  kind: 'transfer' | 'settlement';
  senderId: number;
  receiverId: number;
  senderName: string | null;
  receiverName: string | null;
  amount: number;
  count: number;
};

export type Membership = {
  room: Room;
  players: Player[];
  activity: Activity[];
  ledger: LedgerEntry[];
};

export type FeatureRequest = {
  id: number;
  name: string;
  request: string;
  createdAt: string;
};

export type GameState = {
  user: User;
  rooms: Room[];
  memberships: Membership[];
  users: Player[];
  summary: {
    players: number;
    rooms: number;
    coins: number;
    transfers: number;
  };
};
