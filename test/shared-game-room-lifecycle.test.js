'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    hasSharedGameRoomActivity,
    resetSharedGameRoomForNextRound
} = require('../api-modules/shared-game-room-lifecycle');

test('only rooms with active players, participants, or bookings count as active', () => {
    assert.equal(hasSharedGameRoomActivity({ phase: 'booking', players: 0 }), false);
    assert.equal(hasSharedGameRoomActivity({ phase: 'booking', players: 1 }), true);
    assert.equal(hasSharedGameRoomActivity({ phase: 'booking', participants: { 7: {} } }), true);
    assert.equal(hasSharedGameRoomActivity({ phase: 'booking', bookedCards: [12] }), true);
});

test('round reset clears the previous game and timer state', () => {
    const room = {
        players: 2,
        playerNames: ['A', 'B'],
        bookedCards: [1, 2],
        prizePool: 50,
        participants: { 1: { cards: [] } },
        calledNumbers: [4, 10],
        numberPool: [20],
        winningNumber: 10,
        winnerUserId: 1,
        spinFinishesAt: 123,
        results: { 1: { won: true } },
        settling: true,
        bookingInProgress: true,
        finishedAt: 100,
        phase: 'result',
        status: 'FINISHED',
        timerStartTime: 100,
        timerEndTime: 200,
        timer: 10,
        resetTimer: {}
    };

    resetSharedGameRoomForNextRound(room);

    assert.equal(hasSharedGameRoomActivity(room), false);
    assert.equal(room.phase, 'booking');
    assert.equal(room.status, 'WAITING');
    assert.equal(room.timer, 0);
    assert.equal(room.timerStartTime, null);
    assert.equal(room.timerEndTime, null);
    assert.equal(room.finishedAt, null);
    assert.equal(room.settling, false);
    assert.equal(room.bookingInProgress, false);
    assert.deepEqual(room.bookedCards, []);
    assert.deepEqual(room.participants, {});
    assert.deepEqual(room.calledNumbers, []);
    assert.deepEqual(room.results, {});
});
