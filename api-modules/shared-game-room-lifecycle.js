'use strict';

function hasSharedGameRoomActivity(room) {
    return Boolean(room) && (
        Number(room.players) > 0 ||
        Object.keys(room.participants || {}).length > 0 ||
        (Array.isArray(room.bookedCards) && room.bookedCards.length > 0)
    );
}

function resetSharedGameRoomForNextRound(room) {
    room.players = 0;
    room.playerNames = [];
    room.bookedCards = [];
    room.prizePool = 0;
    room.participants = {};
    room.calledNumbers = [];
    room.numberPool = [];
    room.winningNumber = null;
    room.winnerUserId = null;
    room.spinFinishesAt = null;
    room.results = {};
    room.settling = false;
    room.bookingInProgress = false;
    room.finishedAt = null;
    room.phase = 'booking';
    room.status = 'WAITING';
    room.timerStartTime = null;
    room.timerEndTime = null;
    room.timer = 0;
    room.resetTimer = null;
}

module.exports = { hasSharedGameRoomActivity, resetSharedGameRoomForNextRound };
