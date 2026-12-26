import { Injectable } from '@angular/core';
import { Match, teamPlayerNames } from './match';
import { Constants } from '../shared/constants';
import { AuthService } from '../auth/auth.service';
import { EventService } from '../events/event.service';


@Injectable({
  providedIn: 'root'
})
export class MatchService {
  private pendingSyncs: Promise<unknown> = Promise.resolve();

  constructor(private authService: AuthService, private eventService: EventService) {}

  saveMatchList(matchList: Match[]) {
    localStorage.setItem('match-list', JSON.stringify(matchList))
  }
  loadMatchList():Match[] {
     var matchList: Match[] = []
     let data = localStorage.getItem('match-list')
     if (!data) {
      return matchList
     }
     matchList = JSON.parse(data)
    return matchList
  }
  clearAllData() {
    this.clearMatchList();
    this.clearMatchHistory();
  }
  clearMatchList() {
    localStorage.removeItem('match-list');
  }

  addMatchHistory(match:Match):Match[] {
    let matchHistory: Match[] = []
    let data = localStorage.getItem('match-history')
    if (data) {
      matchHistory = JSON.parse(data)
    }
    match = structuredClone(match)
    matchHistory.push(match)
    this.trackSync(this.syncMatchToSupabase(match));
    localStorage.setItem('match-history', JSON.stringify(matchHistory))
    return matchHistory
  }
  updateMatchHistory(match:Match):Match[] {
    let matchHistory: Match[] = []
    let data = localStorage.getItem('match-history')
    if (data) {
      matchHistory = JSON.parse(data)
    }
    match = structuredClone(match)
    const key = (m: Match) => `${m.courtNo}:${new Date(m.matchTime).getTime()}`;
    let mapMatchHistory = new Map (matchHistory.map(match => [key(match), match]))
    mapMatchHistory.set(key(match), match)
    matchHistory = [...mapMatchHistory.values()];
    localStorage.setItem('match-history', JSON.stringify(matchHistory))
    this.trackSync(this.syncMatchToSupabase(match));
    return matchHistory
  }
  loadMatchHistory():Match[]{
    let data = localStorage.getItem('match-history')
    if (!data) {
      return []
    }
    return JSON.parse(data)
  }
  loadPlayerOpponents():Map<string, string[]>{
    let result = new Map<string, string[]>();
    let history: Match[] = this.loadMatchHistory();
    // Empty names are skipped so a singles match adds exactly one opponent per player.
    const addOpponents = (players: string[], opponents: string[]) => {
      players.forEach(name => result.set(name, [...(result.get(name) ?? []), ...opponents]));
    };
    history.forEach( each => {
      const teamA = teamPlayerNames(each.teamA);
      const teamB = teamPlayerNames(each.teamB);
      addOpponents(teamA, teamB);
      addOpponents(teamB, teamA);
    })
    return result
  }
  clearMatchHistory() {
    localStorage.removeItem('match-history')
  }

  // Resolves once no match save is in flight, whether it worked or not.
  whenIdle(): Promise<unknown> {
    return this.pendingSyncs;
  }

  private trackSync(sync: Promise<void>) {
    const settled = sync.catch(e => console.error('Error syncing to Supabase:', e));
    this.pendingSyncs = Promise.all([this.pendingSyncs, settled]);
  }

  async syncMatchToSupabase(match: Match) {
    const eventKey = Constants.todayEventKey();

    await this.eventService.ensureEventExists(eventKey);

    const supabase = this.authService.getClient();
    const session = await this.authService.getSession();

    const row = {
      event_id: eventKey,
      user_id: session?.user?.id ?? null,
      court_no: match.courtNo,
      match_time: match.matchTime,
      status: match.status,
      team_a_player_1: match.teamA.player1.name,
      team_a_player_2: match.teamA.player2.name,
      team_b_player_1: match.teamB.player1.name,
      team_b_player_2: match.teamB.player2.name,
      who_won: match.whoWon,
    };

    const { error } = await supabase.from('matches').upsert(row)

    if (error) {
      console.error(`Error syncing match court ${match.courtNo} to Supabase:`, error);
    } else {
      console.log(`Match court ${match.courtNo} synced to Supabase`);
    }
  }
}
