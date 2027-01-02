const defaultBalance = {
  "stats": {
    "hero": {
      "hp": 1800,
      "damage": 45,
      "range": 7,
      "speed": 3.5,
      "cooldown": 1.1,
      "cost": 0,
      "xp": 180,
      "radius": 1
    },
    "footman": {
      "hp": 240,
      "damage": 13,
      "range": 1.8,
      "speed": 3.5,
      "cooldown": 1.7,
      "cost": 16,
      "xp": 16,
      "radius": 0.6
    },
    "archer": {
      "hp": 145,
      "damage": 18,
      "range": 9,
      "speed": 3.5,
      "cooldown": 1.8,
      "cost": 22,
      "xp": 22,
      "radius": 0.5
    },
    "musketeer": {
      "hp": 110,
      "damage": 32,
      "range": 13,
      "speed": 3.5,
      "cooldown": 2.5,
      "cost": 36,
      "xp": 32,
      "radius": 0.5
    },
    "knight": {
      "hp": 420,
      "damage": 37,
      "range": 2.2,
      "speed": 5,
      "cooldown": 1.6,
      "cost": 55,
      "xp": 48,
      "radius": 0.8
    },
    "pikeman": {
      "hp": 300,
      "damage": 16,
      "range": 2.3,
      "speed": 3.5,
      "cooldown": 1.7,
      "cost": 24,
      "xp": 24,
      "radius": 0.6
    },
    "swordsman": {
      "hp": 400,
      "damage": 21,
      "range": 1.8,
      "speed": 3.5,
      "cooldown": 1.7,
      "cost": 30,
      "xp": 30,
      "radius": 0.6
    },
    "longbowman": {
      "hp": 170,
      "damage": 22,
      "range": 13.5,
      "speed": 3.5,
      "cooldown": 2,
      "cost": 30,
      "xp": 30,
      "radius": 0.5
    },
    "crossbowman": {
      "hp": 230,
      "damage": 55,
      "range": 10,
      "speed": 3.5,
      "cooldown": 3.6,
      "cost": 34,
      "xp": 34,
      "radius": 0.5
    },
    "sharpshooter": {
      "hp": 170,
      "damage": 70,
      "range": 20,
      "speed": 3.5,
      "cooldown": 4,
      "cost": 40,
      "xp": 38,
      "radius": 0.5
    },
    "grenadier": {
      "hp": 160,
      "damage": 33,
      "range": 8,
      "speed": 3.5,
      "cooldown": 3.7,
      "cost": 40,
      "xp": 38,
      "radius": 0.5
    },
    "lancer": {
      "hp": 540,
      "damage": 40,
      "range": 2.4,
      "speed": 4.4,
      "cooldown": 1.7,
      "cost": 70,
      "xp": 60,
      "radius": 0.8,
      "chargeMultiplier": 3
    },
    "hussar": {
      "hp": 200,
      "damage": 20,
      "range": 2.4,
      "speed": 6.5,
      "cooldown": 1.4,
      "cost": 36,
      "xp": 34,
      "radius": 0.8
    },
    "base": {
      "hp": 6500,
      "damage": 32,
      "range": 22,
      "speed": 0,
      "cooldown": 1.7,
      "cost": 0,
      "xp": 300,
      "radius": 11
    },
    "boss": {
      "hp": 9000,
      "damage": 70,
      "range": 3.4,
      "speed": 2,
      "cooldown": 1.8,
      "cost": 0,
      "xp": 1400,
      "radius": 2.5
    },
    "gate": {
      "hp": 12000,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 150,
      "radius": 5
    },
    "ram": {
      "hp": 1400,
      "damage": 80,
      "range": 4,
      "speed": 1.5,
      "cooldown": 3,
      "cost": 120,
      "xp": 60,
      "radius": 1.8
    },
    "catapult": {
      "hp": 380,
      "damage": 110,
      "range": 42,
      "speed": 1.3,
      "cooldown": 7,
      "cost": 160,
      "xp": 70,
      "radius": 1.4
    },
    "builder": {
      "hp": 220,
      "damage": 0,
      "range": 0,
      "speed": 2.6,
      "cooldown": 1,
      "cost": 0,
      "xp": 16,
      "radius": 0.6
    },
    "cart": {
      "hp": 260,
      "damage": 0,
      "range": 0,
      "speed": 3.4,
      "cooldown": 1,
      "cost": 0,
      "xp": 10,
      "radius": 0.75
    },
    "caravan": {
      "hp": 780,
      "damage": 0,
      "range": 0,
      "speed": 2.72,
      "cooldown": 1,
      "cost": 0,
      "xp": 30,
      "radius": 0.75
    },
    "farm": {
      "hp": 900,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 60,
      "radius": 5.5
    },
    "lumbermill": {
      "hp": 1000,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 60,
      "radius": 7.2
    },
    "goldmine": {
      "hp": 1200,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 80,
      "radius": 10.5
    },
    "quarry": {
      "hp": 1200,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 80,
      "radius": 6.5
    },
    "barracks": {
      "hp": 1600,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 100,
      "radius": 8.5
    },
    "archeryrange": {
      "hp": 1500,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 100,
      "radius": 6.5
    },
    "gunsmith": {
      "hp": 1500,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 100,
      "radius": 6
    },
    "stables": {
      "hp": 1600,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 100,
      "radius": 7.5
    },
    "siegeworkshop": {
      "hp": 1800,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 120,
      "radius": 8.5
    },
    "smithy": {
      "hp": 1400,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 100,
      "radius": 7.2
    },
    "market": {
      "hp": 1400,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 100,
      "radius": 7.5
    },
    "timberwall": {
      "hp": 500,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 0,
      "radius": 1
    },
    "stonewall": {
      "hp": 1500,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 0,
      "radius": 1
    },
    "timbergate": {
      "hp": 800,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 0,
      "radius": 4
    },
    "stonegate": {
      "hp": 2400,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 0,
      "radius": 4
    },
    "timbertower": {
      "hp": 600,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 0,
      "radius": 2.5
    },
    "stonetower": {
      "hp": 1800,
      "damage": 0,
      "range": 0,
      "speed": 0,
      "cooldown": 1,
      "cost": 0,
      "xp": 0,
      "radius": 2.5
    }
  },
  "rules": {
    "tick": 0.05,
    "armyCap": 40,
    "regimentCount": 9,
    "startingFootmen": 4,
    "startingGold": 360,
    "startingWood": 40,
    "startingOre": 30,
    "income": 4,
    "spawnInterval": 20,
    "startingCycleUnits": 2,
    "maxCycleUnits": 8,
    "maxProductionReserve": 5000,
    "killBounty": 0.5,
    "incomeRates": {
      "gold": [
        0,
        4,
        6,
        9
      ],
      "wood": [
        0,
        1.2,
        2,
        3
      ],
      "ore": [
        0,
        0.9,
        1.5,
        2.5
      ]
    },
    "hero": {
      "xpPerLevel": 30,
      "respawn": [
        16,
        24,
        32,
        40
      ],
      "mana": 120,
      "manaRegen": 3,
      "hpRegen": 2,
      "deathLevels": 2
    },
    "ai": {
      "thinkInterval": 3,
      "firstAttack": 150,
      "baseAssault": 240,
      "minAttackArmy": 12,
      "retreatHp": 0.3,
      "defendRadius": 40
    },
    "aiPlanner": false
  },
  "troopCosts": {
    "footman": {
      "gold": 16,
      "wood": 0,
      "ore": 0
    },
    "archer": {
      "gold": 22,
      "wood": 10,
      "ore": 0
    },
    "musketeer": {
      "gold": 36,
      "wood": 0,
      "ore": 12
    },
    "knight": {
      "gold": 55,
      "wood": 8,
      "ore": 16
    },
    "ram": {
      "gold": 120,
      "wood": 90,
      "ore": 20
    },
    "catapult": {
      "gold": 160,
      "wood": 110,
      "ore": 50
    }
  },
  "support": {
    "resupply": {
      "cost": {
        "gold": 60,
        "wood": 50,
        "ore": 35
      },
      "tier": 1,
      "cooldown": 45,
      "radius": 18,
      "heal": 0.2,
      "cohesion": 20
    },
    "siege": {
      "cost": {
        "gold": 100,
        "wood": 60,
        "ore": 60
      },
      "tier": 2,
      "cooldown": 75,
      "duration": 35
    }
  },
  "gates": {
    "repair": {
      "gold": 400,
      "wood": 100,
      "ore": 100
    },
    "tower": {
      "gold": 900,
      "wood": 150,
      "ore": 120
    },
    "towerTime": 30,
    "capacity": 3,
    "rangeBonus": 6,
    "damageBonus": 1.25,
    "mitigation": 0.35
  },
  "territoryBuilds": {
    "barracks": {
      "cost": {
        "gold": 350,
        "wood": 80,
        "ore": 60
      },
      "time": 25
    },
    "goldmine": {
      "cost": {
        "gold": 300,
        "wood": 60,
        "ore": 40
      },
      "time": 20
    },
    "forest": {
      "cost": {
        "gold": 180,
        "wood": 20,
        "ore": 0
      },
      "time": 15
    },
    "quarry": {
      "cost": {
        "gold": 200,
        "wood": 20,
        "ore": 30
      },
      "time": 15
    }
  },
  "upgrades": {
    "base": {
      "2": {
        "cost": {
          "gold": 240,
          "wood": 80,
          "ore": 60
        },
        "time": 45,
        "requiresTier": 1
      },
      "3": {
        "cost": {
          "gold": 480,
          "wood": 160,
          "ore": 120
        },
        "time": 75,
        "requiresTier": 2
      },
      "4": {
        "cost": {
          "gold": 900,
          "wood": 260,
          "ore": 220
        },
        "time": 90,
        "requiresTier": 3
      }
    },
    "barracks": {
      "2": {
        "cost": {
          "gold": 180,
          "wood": 40,
          "ore": 30
        },
        "time": 15,
        "requiresTier": 1
      },
      "3": {
        "cost": {
          "gold": 320,
          "wood": 80,
          "ore": 60
        },
        "time": 25,
        "requiresTier": 2
      }
    },
    "crafting": {
      "1": {
        "cost": {
          "gold": 70,
          "wood": 25,
          "ore": 15
        },
        "time": 15,
        "requiresTier": 1
      },
      "2": {
        "cost": {
          "gold": 400,
          "wood": 80,
          "ore": 100
        },
        "time": 25,
        "requiresTier": 2
      }
    },
    "goldmine": {
      "2": {
        "cost": {
          "gold": 250,
          "wood": 40,
          "ore": 30
        },
        "time": 15,
        "requiresTier": 2
      },
      "3": {
        "cost": {
          "gold": 400,
          "wood": 80,
          "ore": 60
        },
        "time": 25,
        "requiresTier": 3
      }
    },
    "forest": {
      "1": {
        "cost": {
          "gold": 75,
          "wood": 0,
          "ore": 0
        },
        "time": 15,
        "requiresTier": 1
      },
      "2": {
        "cost": {
          "gold": 150,
          "wood": 40,
          "ore": 20
        },
        "time": 15,
        "requiresTier": 2
      },
      "3": {
        "cost": {
          "gold": 240,
          "wood": 70,
          "ore": 40
        },
        "time": 25,
        "requiresTier": 3
      }
    },
    "quarry": {
      "1": {
        "cost": {
          "gold": 75,
          "wood": 0,
          "ore": 0
        },
        "time": 15,
        "requiresTier": 1
      },
      "2": {
        "cost": {
          "gold": 150,
          "wood": 30,
          "ore": 25
        },
        "time": 15,
        "requiresTier": 2
      },
      "3": {
        "cost": {
          "gold": 240,
          "wood": 60,
          "ore": 50
        },
        "time": 25,
        "requiresTier": 3
      }
    }
  },
  "doctrine": {
    "aggressive": {
      "aggro": 13,
      "leash": 16
    },
    "defensive": {
      "aggro": 7,
      "leash": 8
    },
    "charge": {
      "aggro": 18,
      "leash": 22
    }
  },
  "utility": {
    "inertiaBonus": 0.25,
    "commitSeconds": 1.5,
    "decisionTicks": 5,
    "decisionsPerTick": 3,
    "decisionMaxWaitTicks": 6,
    "routBelow": 0,
    "engageRetarget": 8,
    "engageStandoff": 0,
    "stepBackDistance": 8,
    "fallBackDistance": 15,
    "gateHoldDepth": 12,
    "pursueLimit": 25,
    "attackChaseLimit": 25,
    "commitStallSeconds": 1,
    "sidestepLookAhead": 3,
    "dealBeatSeconds": 0.5,
    "garrisonQuiet": 10,
    "considerations": {
      "forceRadius": 40,
      "proximityFactor": 3,
      "homeFalloff": 60,
      "heroFalloff": 60,
      "flankThreatWeight": 0.5,
      "closingRadius": 12,
      "defendRadius": 40,
      "gateRadius": 25,
      "pursueRadius": 50
    },
    "units": {
      "engineDanger": 12,
      "engineEscort": 10,
      "siege": [
        {
          "id": "station",
          "weight": 0.05,
          "considerations": []
        },
        {
          "id": "strike",
          "weight": 1,
          "considerations": [
            {
              "consideration": "targetAtHand",
              "curve": {
                "kind": "linear"
              }
            }
          ]
        },
        {
          "id": "pullback",
          "weight": 3,
          "considerations": [
            {
              "consideration": "threatened",
              "curve": {
                "kind": "linear"
              }
            },
            {
              "consideration": "escorted",
              "curve": {
                "kind": "linear",
                "invert": true
              }
            }
          ]
        }
      ],
      "boss": [
        {
          "id": "guard",
          "weight": 0.05,
          "considerations": []
        },
        {
          "id": "engage",
          "weight": 1,
          "considerations": [
            {
              "consideration": "intruder",
              "curve": {
                "kind": "linear"
              }
            }
          ]
        },
        {
          "id": "return",
          "weight": 0.5,
          "considerations": [
            {
              "consideration": "offPost",
              "curve": {
                "kind": "linear"
              }
            },
            {
              "consideration": "intruder",
              "curve": {
                "kind": "linear",
                "invert": true
              }
            }
          ]
        }
      ],
      "hero": [
        {
          "id": "hold",
          "weight": 0.05,
          "considerations": []
        },
        {
          "id": "march",
          "weight": 1,
          "considerations": [
            {
              "consideration": "hasPlan",
              "curve": {
                "kind": "linear"
              }
            }
          ]
        },
        {
          "id": "engage",
          "weight": 0.5,
          "considerations": [
            {
              "consideration": "enemyAtHand",
              "curve": {
                "kind": "linear"
              }
            }
          ]
        },
        {
          "id": "withdraw",
          "weight": 10,
          "considerations": [
            {
              "consideration": "hurt",
              "curve": {
                "kind": "linear"
              }
            }
          ]
        }
      ]
    },
    "behaviours": [
      {
        "id": "hold",
        "weight": 0.05,
        "considerations": []
      },
      {
        "id": "march",
        "weight": 1,
        "considerations": [
          {
            "consideration": "enemyProximity",
            "curve": {
              "kind": "linear",
              "invert": true,
              "floor": 0.15
            }
          }
        ]
      },
      {
        "id": "engage",
        "weight": 1,
        "considerations": [
          {
            "consideration": "enemyProximity",
            "curve": {
              "kind": "linear"
            }
          },
          {
            "consideration": "forceRatio",
            "curve": {
              "kind": "linear",
              "from": 0.15,
              "to": 0.5
            }
          },
          {
            "consideration": "cohesion",
            "curve": {
              "kind": "linear",
              "from": 0.2,
              "to": 0.6
            }
          }
        ]
      },
      {
        "id": "charge",
        "weight": 1,
        "considerations": []
      },
      {
        "id": "shoot",
        "weight": 4,
        "considerations": [
          {
            "consideration": "replyReady",
            "curve": {
              "kind": "linear"
            }
          },
          {
            "consideration": "rangedShare",
            "curve": {
              "kind": "linear",
              "from": 0.3,
              "to": 0.8
            }
          },
          {
            "consideration": "enemyClosing",
            "curve": {
              "kind": "linear",
              "invert": true,
              "floor": 0.5
            }
          }
        ]
      },
      {
        "id": "stepback",
        "weight": 4,
        "considerations": [
          {
            "consideration": "rangedShare",
            "curve": {
              "kind": "linear",
              "from": 0.3,
              "to": 0.8
            }
          },
          {
            "consideration": "enemyClosing",
            "curve": {
              "kind": "linear"
            }
          },
          {
            "consideration": "wayBack",
            "curve": {
              "kind": "step",
              "from": 0
            }
          }
        ]
      },
      {
        "id": "fallback",
        "weight": 4,
        "considerations": [
          {
            "consideration": "cohesion",
            "curve": {
              "kind": "linear",
              "from": 0.1,
              "to": 0.3,
              "invert": true
            }
          },
          {
            "consideration": "forceRatio",
            "curve": {
              "kind": "linear",
              "from": 0.1,
              "to": 0.35,
              "invert": true
            }
          },
          {
            "consideration": "flankRearThreat",
            "curve": {
              "kind": "linear",
              "floor": 0.5
            }
          },
          {
            "consideration": "distanceToBase",
            "curve": {
              "kind": "linear",
              "from": 0.8,
              "to": 1,
              "invert": true
            }
          }
        ]
      },
      {
        "id": "rout",
        "weight": 50,
        "considerations": [
          {
            "consideration": "cohesion",
            "curve": {
              "kind": "step",
              "from": 0,
              "invert": true
            }
          },
          {
            "consideration": "forceRatio",
            "curve": {
              "kind": "linear",
              "invert": true,
              "floor": 0.5
            }
          },
          {
            "consideration": "flankRearThreat",
            "curve": {
              "kind": "linear",
              "floor": 0.5
            }
          },
          {
            "consideration": "distanceToBase",
            "curve": {
              "kind": "linear",
              "from": 0.8,
              "to": 1,
              "invert": true
            }
          },
          {
            "consideration": "heroNear",
            "curve": {
              "kind": "linear",
              "from": 0.5,
              "to": 1,
              "invert": true
            }
          }
        ]
      },
      {
        "id": "rally",
        "weight": 100,
        "considerations": [
          {
            "consideration": "rallyReady",
            "curve": {
              "kind": "step",
              "from": 0.999
            }
          }
        ]
      },
      {
        "id": "defend",
        "weight": 3,
        "considerations": [
          {
            "consideration": "baseThreat",
            "curve": {
              "kind": "linear",
              "to": 0.25
            }
          },
          {
            "consideration": "distanceToBase",
            "curve": {
              "kind": "linear",
              "from": 0.2,
              "to": 0.6
            }
          }
        ]
      },
      {
        "id": "pursue",
        "weight": 2,
        "considerations": [
          {
            "consideration": "beatenEnemyNear",
            "curve": {
              "kind": "linear",
              "from": 0.8,
              "to": 1
            }
          },
          {
            "consideration": "forceRatio",
            "curve": {
              "kind": "linear",
              "from": 0.2,
              "to": 0.45
            }
          },
          {
            "consideration": "pursuitSpent",
            "curve": {
              "kind": "linear",
              "from": 0.8,
              "to": 1,
              "invert": true
            }
          }
        ]
      },
      {
        "id": "regroup",
        "weight": 1.5,
        "considerations": [
          {
            "consideration": "heroFar",
            "curve": {
              "kind": "linear",
              "from": 0.25,
              "to": 0.75
            }
          },
          {
            "consideration": "enemyProximity",
            "curve": {
              "kind": "linear",
              "from": 0,
              "to": 0.2,
              "invert": true
            }
          },
          {
            "consideration": "baseThreat",
            "curve": {
              "kind": "linear",
              "from": 0,
              "to": 0.05,
              "invert": true
            }
          },
          {
            "consideration": "strikeNear",
            "curve": {
              "kind": "linear",
              "from": 0,
              "to": 0.2,
              "invert": true
            }
          },
          {
            "consideration": "orderDone",
            "curve": {
              "kind": "step",
              "from": 0
            }
          }
        ]
      },
      {
        "id": "garrison",
        "weight": 5,
        "considerations": [
          {
            "consideration": "baseThreat",
            "curve": {
              "kind": "linear",
              "from": 0,
              "to": 0.05
            }
          },
          {
            "consideration": "towerOpen",
            "curve": {
              "kind": "step",
              "from": 0
            }
          }
        ]
      }
    ],
    "stance": {
      "move": {
        "march": "forced",
        "rout": "allowed",
        "rally": "allowed"
      },
      "moveEngaged": {
        "march": "allowed",
        "rout": "allowed",
        "rally": "allowed"
      },
      "stand": {
        "march": "allowed",
        "rout": "allowed",
        "rally": "allowed"
      },
      "advance": {
        "hold": "allowed",
        "march": "allowed",
        "engage": "allowed",
        "charge": "allowed",
        "shoot": "allowed",
        "stepback": "allowed",
        "fallback": "allowed",
        "defend": "allowed",
        "pursue": "allowed",
        "regroup": "allowed",
        "garrison": "allowed",
        "rout": "allowed",
        "rally": "allowed"
      },
      "hold": {
        "hold": "allowed",
        "shoot": "allowed",
        "rout": "allowed",
        "rally": "allowed"
      },
      "attack": {
        "march": "allowed",
        "charge": "allowed",
        "shoot": "allowed",
        "rout": "allowed",
        "rally": "allowed"
      },
      "follow": {
        "hold": "allowed",
        "march": "allowed",
        "shoot": "allowed",
        "defend": "allowed",
        "rout": "allowed",
        "rally": "allowed"
      },
      "retreat": {
        "fallback": "forced",
        "rally": "allowed"
      }
    },
    "doctrineFit": {
      "aggressive": {
        "engage": 1.5,
        "charge": 1.5,
        "pursue": 1.5
      },
      "defensive": {
        "engage": 0.1,
        "hold": 1.5,
        "shoot": 1.5,
        "stepback": 1.5,
        "defend": 1.5,
        "charge": 0,
        "pursue": 0
      },
      "charge": {
        "engage": 1.5,
        "charge": 1.5
      }
    }
  },
  "cohesion": {
    "casualtyLoss": 8,
    "heroDeathLoss": 35,
    "chargeLoss": 22,
    "recovery": 2.5,
    "separationDistance": 7,
    "flankHitLoss": 0.4,
    "rearHitLoss": 1.2,
    "heroDeathRadius": 60,
    "hitRange": 25,
    "hitInterval": 1,
    "bossSmashLoss": 3.3
  },
  "routing": {
    "quietRadius": 25,
    "rallySeconds": 6,
    "heroRallySeconds": 3,
    "heroRadius": 20,
    "ralliedCohesion": 40,
    "rearDamageMultiplier": 1.5,
    "homeRadius": 30,
    "homeShare": 0.6,
    "maxSeconds": 60,
    "musterRadius": 15
  },
  "abilities": {
    "rally": {
      "cost": 45,
      "cooldown": 24,
      "duration": 10,
      "radius": 16,
      "attackSpeed": 1.4,
      "movement": 1.25,
      "cohesion": 30
    },
    "wind": {
      "cost": 40,
      "cooldown": 22,
      "heal": 0.3
    },
    "cleave": {
      "cost": 35,
      "cooldown": 18,
      "radius": 6
    },
    "warcry": {
      "cost": 45,
      "cooldown": 32,
      "duration": 12,
      "radius": 16
    },
    "standfast": {
      "cost": 45,
      "cooldown": 32,
      "duration": 12,
      "radius": 16
    },
    "ultimate": {
      "cost": 90,
      "cooldown": 90,
      "radius": 20
    }
  },
  "skills": {
    "rally": {
      "max": 5,
      "level": 1,
      "tier": 1
    },
    "discipline": {
      "max": 5,
      "level": 5,
      "tier": 1
    },
    "inspiration": {
      "max": 3,
      "level": 12,
      "tier": 2,
      "prerequisiteRank": 2
    },
    "cleave": {
      "max": 5,
      "level": 1,
      "tier": 1
    },
    "martial": {
      "max": 5,
      "level": 5,
      "tier": 1
    },
    "warcry": {
      "max": 3,
      "level": 12,
      "tier": 2,
      "prerequisiteRank": 2
    },
    "wind": {
      "max": 5,
      "level": 1,
      "tier": 1
    },
    "resilience": {
      "max": 5,
      "level": 5,
      "tier": 1
    },
    "standfast": {
      "max": 3,
      "level": 12,
      "tier": 2,
      "prerequisiteRank": 2
    },
    "ultimate": {
      "max": 1,
      "level": 20,
      "tier": 2
    }
  },
  "boss": {
    "smashInterval": 8,
    "smashRadius": 10,
    "smashDamage": 90,
    "gold": 650,
    "ore": 100
  },
  "items": {
    "sword": {
      "buy": 220,
      "sell": 100,
      "bonuses": {
        "melee": 40
      },
      "tier": 1,
      "cost": {
        "gold": 0,
        "wood": 40,
        "ore": 35
      },
      "craftTime": 5
    },
    "armor": {
      "buy": 300,
      "sell": 130,
      "bonuses": {
        "hp": 400,
        "mitigation": 0.15
      },
      "tier": 1,
      "cost": {
        "gold": 90,
        "wood": 0,
        "ore": 50
      },
      "craftTime": 5
    },
    "bow": {
      "buy": 300,
      "sell": 140,
      "bonuses": {
        "ranged": 25,
        "range": 2
      },
      "tier": 1,
      "cost": {
        "gold": 60,
        "wood": 70,
        "ore": 20
      },
      "craftTime": 8
    },
    "boots": {
      "buy": 350,
      "sell": 150,
      "bonuses": {
        "speed": 0.25
      },
      "tier": 1,
      "cost": {
        "gold": 100,
        "wood": 35,
        "ore": 25
      },
      "craftTime": 8
    },
    "amulet": {
      "buy": 400,
      "sell": 180,
      "bonuses": {
        "mana": 40,
        "manaRegen": 1
      },
      "tier": 1,
      "cost": {
        "gold": 130,
        "wood": 20,
        "ore": 60
      },
      "craftTime": 10
    },
    "captainblade": {
      "buy": 850,
      "sell": 350,
      "bonuses": {
        "melee": 100
      },
      "tier": 2,
      "cost": {
        "gold": 300,
        "wood": 80,
        "ore": 140
      },
      "craftTime": 18
    },
    "runicarmor": {
      "buy": 1100,
      "sell": 500,
      "bonuses": {
        "hp": 800,
        "mitigation": 0.25,
        "hpRegen": 2
      },
      "tier": 2,
      "cost": {
        "gold": 380,
        "wood": 80,
        "ore": 160
      },
      "craftTime": 20
    },
    "kingsblade": {
      "buy": 2400,
      "sell": 1000,
      "bonuses": {
        "melee": 240,
        "hp": 300
      }
    },
    "dragonbow": {
      "buy": 2600,
      "sell": 1100,
      "bonuses": {
        "ranged": 130,
        "range": 7
      }
    },
    "bulwark": {
      "buy": 2800,
      "sell": 1200,
      "bonuses": {
        "hp": 1600,
        "mitigation": 0.4
      }
    },
    "archmage": {
      "buy": 2100,
      "sell": 900,
      "bonuses": {
        "mana": 140,
        "manaRegen": 5,
        "hpRegen": 5
      }
    }
  },
  "potion": {
    "buy": 90,
    "heal": 0.4
  },
  "shopTomes": {
    "warcry": {
      "buy": 1600
    },
    "standfast": {
      "buy": 2000
    }
  },
  "attackModifiers": {
    "normal": {
      "footman": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1.7,
        "pikeman": 1,
        "swordsman": 0.85,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1.7,
        "hussar": 1.7,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1.5,
        "catapult": 1.3,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "archer": {
        "hero": 1,
        "footman": 1.3,
        "archer": 1,
        "musketeer": 1,
        "knight": 0.75,
        "pikeman": 1.5,
        "swordsman": 1.3,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 0.75,
        "hussar": 0.75,
        "base": 0.55,
        "boss": 1,
        "gate": 0.55,
        "ram": 0.35,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 0.55,
        "lumbermill": 0.55,
        "goldmine": 0.55,
        "quarry": 0.55,
        "barracks": 0.55,
        "archeryrange": 0.55,
        "gunsmith": 0.55,
        "stables": 0.55,
        "siegeworkshop": 0.55,
        "smithy": 0.55,
        "market": 0.55,
        "timberwall": 0.55,
        "stonewall": 0.55,
        "timbergate": 0.55,
        "stonegate": 0.55,
        "timbertower": 0.55,
        "stonetower": 0.55
      },
      "musketeer": {
        "hero": 1.15,
        "footman": 0.85,
        "archer": 1,
        "musketeer": 1,
        "knight": 1.35,
        "pikeman": 1,
        "swordsman": 0.85,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1.35,
        "hussar": 1.35,
        "base": 0.8,
        "boss": 1,
        "gate": 0.8,
        "ram": 0.5,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 0.8,
        "lumbermill": 0.8,
        "goldmine": 0.8,
        "quarry": 0.8,
        "barracks": 0.8,
        "archeryrange": 0.8,
        "gunsmith": 0.8,
        "stables": 0.8,
        "siegeworkshop": 0.8,
        "smithy": 0.8,
        "market": 0.8,
        "timberwall": 0.8,
        "stonewall": 0.8,
        "timbergate": 0.8,
        "stonegate": 0.8,
        "timbertower": 0.8,
        "stonetower": 0.8
      },
      "knight": {
        "hero": 1,
        "footman": 1,
        "archer": 1.35,
        "musketeer": 1.35,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1.35,
        "crossbowman": 1,
        "sharpshooter": 1.35,
        "grenadier": 1.35,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1.4,
        "catapult": 1.6,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "pikeman": {
        "hero": 1,
        "footman": 1.25,
        "archer": 1,
        "musketeer": 1,
        "knight": 2.4,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 2.4,
        "hussar": 2.4,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1.5,
        "catapult": 1.3,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "swordsman": {
        "hero": 1,
        "footman": 1.3,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1.3,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1.5,
        "catapult": 1.3,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "longbowman": {
        "hero": 1,
        "footman": 1.6,
        "archer": 1,
        "musketeer": 1,
        "knight": 0.75,
        "pikeman": 2,
        "swordsman": 1.3,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 0.75,
        "hussar": 0.75,
        "base": 0.55,
        "boss": 1,
        "gate": 0.55,
        "ram": 0.35,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 0.55,
        "lumbermill": 0.55,
        "goldmine": 0.55,
        "quarry": 0.55,
        "barracks": 0.55,
        "archeryrange": 0.55,
        "gunsmith": 0.55,
        "stables": 0.55,
        "siegeworkshop": 0.55,
        "smithy": 0.55,
        "market": 0.55,
        "timberwall": 0.55,
        "stonewall": 0.55,
        "timbergate": 0.55,
        "stonegate": 0.55,
        "timbertower": 0.55,
        "stonetower": 0.55
      },
      "crossbowman": {
        "hero": 1.5,
        "footman": 0.9,
        "archer": 1,
        "musketeer": 1,
        "knight": 2.5,
        "pikeman": 1.6,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 2.6,
        "hussar": 2.5,
        "base": 0.55,
        "boss": 1,
        "gate": 0.55,
        "ram": 0.5,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 0.55,
        "lumbermill": 0.55,
        "goldmine": 0.55,
        "quarry": 0.55,
        "barracks": 0.55,
        "archeryrange": 0.55,
        "gunsmith": 0.55,
        "stables": 0.55,
        "siegeworkshop": 0.55,
        "smithy": 0.55,
        "market": 0.55,
        "timberwall": 0.55,
        "stonewall": 0.55,
        "timbergate": 0.55,
        "stonegate": 0.55,
        "timbertower": 0.55,
        "stonetower": 0.55
      },
      "sharpshooter": {
        "hero": 1.15,
        "footman": 0.85,
        "archer": 1,
        "musketeer": 1,
        "knight": 1.2,
        "pikeman": 1,
        "swordsman": 0.85,
        "longbowman": 1,
        "crossbowman": 2.5,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1.35,
        "hussar": 1.35,
        "base": 0.8,
        "boss": 1,
        "gate": 0.8,
        "ram": 0.5,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 0.8,
        "lumbermill": 0.8,
        "goldmine": 0.8,
        "quarry": 0.8,
        "barracks": 0.8,
        "archeryrange": 0.8,
        "gunsmith": 0.8,
        "stables": 0.8,
        "siegeworkshop": 0.8,
        "smithy": 0.8,
        "market": 0.8,
        "timberwall": 0.8,
        "stonewall": 0.8,
        "timbergate": 0.8,
        "stonegate": 0.8,
        "timbertower": 0.8,
        "stonetower": 0.8
      },
      "grenadier": {
        "hero": 1,
        "footman": 1,
        "archer": 0.5,
        "musketeer": 0.5,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 0.5,
        "crossbowman": 0.5,
        "sharpshooter": 0.5,
        "grenadier": 0.5,
        "lancer": 1,
        "hussar": 1,
        "base": 1.5,
        "boss": 1,
        "gate": 0.8,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1.5,
        "lumbermill": 1.5,
        "goldmine": 1.5,
        "quarry": 1.5,
        "barracks": 1.5,
        "archeryrange": 1.5,
        "gunsmith": 1.5,
        "stables": 1.5,
        "siegeworkshop": 1.5,
        "smithy": 1.5,
        "market": 1.5,
        "timberwall": 0.8,
        "stonewall": 0.8,
        "timbergate": 0.8,
        "stonegate": 0.8,
        "timbertower": 0.8,
        "stonetower": 0.8
      },
      "lancer": {
        "hero": 1,
        "footman": 1,
        "archer": 1.35,
        "musketeer": 1.35,
        "knight": 1.05,
        "pikeman": 1,
        "swordsman": 1.1,
        "longbowman": 1.35,
        "crossbowman": 1,
        "sharpshooter": 1.35,
        "grenadier": 1.35,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1.4,
        "catapult": 1.6,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "hussar": {
        "hero": 1,
        "footman": 1,
        "archer": 2,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 2,
        "crossbowman": 2,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 2,
        "builder": 2,
        "cart": 2,
        "caravan": 2,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "hero": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 0.75,
        "boss": 1,
        "gate": 0.75,
        "ram": 1.4,
        "catapult": 1.3,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 0.75,
        "lumbermill": 0.75,
        "goldmine": 0.75,
        "quarry": 0.75,
        "barracks": 0.75,
        "archeryrange": 0.75,
        "gunsmith": 0.75,
        "stables": 0.75,
        "siegeworkshop": 0.75,
        "smithy": 0.75,
        "market": 0.75,
        "timberwall": 0.75,
        "stonewall": 0.75,
        "timbergate": 0.75,
        "stonegate": 0.75,
        "timbertower": 0.75,
        "stonetower": 0.75
      },
      "base": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "boss": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "gate": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "ram": {
        "hero": 0.1,
        "footman": 0.1,
        "archer": 0.1,
        "musketeer": 0.1,
        "knight": 0.1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 0.1,
        "crossbowman": 0.1,
        "sharpshooter": 0.1,
        "grenadier": 0.1,
        "lancer": 0.1,
        "hussar": 0.1,
        "base": 2.5,
        "boss": 0.1,
        "gate": 6,
        "ram": 0.5,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 2.5,
        "lumbermill": 2.5,
        "goldmine": 2.5,
        "quarry": 2.5,
        "barracks": 2.5,
        "archeryrange": 2.5,
        "gunsmith": 2.5,
        "stables": 2.5,
        "siegeworkshop": 2.5,
        "smithy": 2.5,
        "market": 2.5,
        "timberwall": 2.5,
        "stonewall": 2.5,
        "timbergate": 1.35,
        "stonegate": 1.35,
        "timbertower": 2.5,
        "stonetower": 2.5
      },
      "catapult": {
        "hero": 0.4,
        "footman": 0.7,
        "archer": 0.8,
        "musketeer": 0.8,
        "knight": 0.5,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 0.8,
        "crossbowman": 0.8,
        "sharpshooter": 0.8,
        "grenadier": 0.8,
        "lancer": 0.5,
        "hussar": 0.5,
        "base": 3,
        "boss": 0.3,
        "gate": 1.5,
        "ram": 1.2,
        "catapult": 1.5,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 3,
        "lumbermill": 3,
        "goldmine": 3,
        "quarry": 3,
        "barracks": 3,
        "archeryrange": 3,
        "gunsmith": 3,
        "stables": 3,
        "siegeworkshop": 3,
        "smithy": 3,
        "market": 3,
        "timberwall": 0.275,
        "stonewall": 0.323,
        "timbergate": 1.5,
        "stonegate": 1.5,
        "timbertower": 0.163,
        "stonetower": 0.195
      },
      "builder": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "cart": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "caravan": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "farm": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "lumbermill": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "goldmine": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "quarry": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "barracks": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "archeryrange": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "gunsmith": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "stables": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "siegeworkshop": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "smithy": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "market": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "timberwall": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "stonewall": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "timbergate": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "stonegate": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "timbertower": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "stonetower": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      }
    },
    "melee": {
      "footman": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1.7,
        "pikeman": 1,
        "swordsman": 0.85,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1.7,
        "hussar": 1.7,
        "base": 1.4,
        "boss": 1,
        "gate": 2.1,
        "ram": 1.5,
        "catapult": 1.3,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1.4,
        "lumbermill": 1.4,
        "goldmine": 1.4,
        "quarry": 1.4,
        "barracks": 1.4,
        "archeryrange": 1.4,
        "gunsmith": 1.4,
        "stables": 1.4,
        "siegeworkshop": 1.4,
        "smithy": 1.4,
        "market": 1.4,
        "timberwall": 1.4,
        "stonewall": 1.4,
        "timbergate": 2.1,
        "stonegate": 2.1,
        "timbertower": 1.4,
        "stonetower": 1.4
      },
      "archer": {
        "hero": 1,
        "footman": 1.3,
        "archer": 1,
        "musketeer": 1,
        "knight": 0.75,
        "pikeman": 1.5,
        "swordsman": 1.3,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 0.75,
        "hussar": 0.75,
        "base": 0.55,
        "boss": 1,
        "gate": 0.55,
        "ram": 0.35,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 0.55,
        "lumbermill": 0.55,
        "goldmine": 0.55,
        "quarry": 0.55,
        "barracks": 0.55,
        "archeryrange": 0.55,
        "gunsmith": 0.55,
        "stables": 0.55,
        "siegeworkshop": 0.55,
        "smithy": 0.55,
        "market": 0.55,
        "timberwall": 0.55,
        "stonewall": 0.55,
        "timbergate": 0.55,
        "stonegate": 0.55,
        "timbertower": 0.55,
        "stonetower": 0.55
      },
      "musketeer": {
        "hero": 1.15,
        "footman": 0.85,
        "archer": 1,
        "musketeer": 1,
        "knight": 1.35,
        "pikeman": 1,
        "swordsman": 0.85,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1.35,
        "hussar": 1.35,
        "base": 1.12,
        "boss": 1,
        "gate": 1.68,
        "ram": 0.5,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1.12,
        "lumbermill": 1.12,
        "goldmine": 1.12,
        "quarry": 1.12,
        "barracks": 1.12,
        "archeryrange": 1.12,
        "gunsmith": 1.12,
        "stables": 1.12,
        "siegeworkshop": 1.12,
        "smithy": 1.12,
        "market": 1.12,
        "timberwall": 1.12,
        "stonewall": 1.12,
        "timbergate": 1.68,
        "stonegate": 1.68,
        "timbertower": 1.12,
        "stonetower": 1.12
      },
      "knight": {
        "hero": 1,
        "footman": 1,
        "archer": 1.35,
        "musketeer": 1.35,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1.35,
        "crossbowman": 1,
        "sharpshooter": 1.35,
        "grenadier": 1.35,
        "lancer": 1,
        "hussar": 1,
        "base": 1.05,
        "boss": 1,
        "gate": 2.1,
        "ram": 1.4,
        "catapult": 1.6,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1.05,
        "lumbermill": 1.05,
        "goldmine": 1.05,
        "quarry": 1.05,
        "barracks": 1.05,
        "archeryrange": 1.05,
        "gunsmith": 1.05,
        "stables": 1.05,
        "siegeworkshop": 1.05,
        "smithy": 1.05,
        "market": 1.05,
        "timberwall": 1.05,
        "stonewall": 1.05,
        "timbergate": 2.1,
        "stonegate": 2.1,
        "timbertower": 1.05,
        "stonetower": 1.05
      },
      "pikeman": {
        "hero": 1,
        "footman": 1.25,
        "archer": 1,
        "musketeer": 1,
        "knight": 2.4,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 2.4,
        "hussar": 2.4,
        "base": 1.4,
        "boss": 1,
        "gate": 2.1,
        "ram": 1.5,
        "catapult": 1.3,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1.4,
        "lumbermill": 1.4,
        "goldmine": 1.4,
        "quarry": 1.4,
        "barracks": 1.4,
        "archeryrange": 1.4,
        "gunsmith": 1.4,
        "stables": 1.4,
        "siegeworkshop": 1.4,
        "smithy": 1.4,
        "market": 1.4,
        "timberwall": 1.4,
        "stonewall": 1.4,
        "timbergate": 2.1,
        "stonegate": 2.1,
        "timbertower": 1.4,
        "stonetower": 1.4
      },
      "swordsman": {
        "hero": 1,
        "footman": 1.3,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1.3,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1.4,
        "boss": 1,
        "gate": 2.1,
        "ram": 1.5,
        "catapult": 1.3,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1.4,
        "lumbermill": 1.4,
        "goldmine": 1.4,
        "quarry": 1.4,
        "barracks": 1.4,
        "archeryrange": 1.4,
        "gunsmith": 1.4,
        "stables": 1.4,
        "siegeworkshop": 1.4,
        "smithy": 1.4,
        "market": 1.4,
        "timberwall": 1.4,
        "stonewall": 1.4,
        "timbergate": 1.95,
        "stonegate": 2.1,
        "timbertower": 1.4,
        "stonetower": 1.4
      },
      "longbowman": {
        "hero": 1,
        "footman": 1.6,
        "archer": 1,
        "musketeer": 1,
        "knight": 0.75,
        "pikeman": 2,
        "swordsman": 1.3,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 0.75,
        "hussar": 0.75,
        "base": 0.55,
        "boss": 1,
        "gate": 0.55,
        "ram": 0.35,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 0.55,
        "lumbermill": 0.55,
        "goldmine": 0.55,
        "quarry": 0.55,
        "barracks": 0.55,
        "archeryrange": 0.55,
        "gunsmith": 0.55,
        "stables": 0.55,
        "siegeworkshop": 0.55,
        "smithy": 0.55,
        "market": 0.55,
        "timberwall": 0.55,
        "stonewall": 0.55,
        "timbergate": 0.55,
        "stonegate": 0.55,
        "timbertower": 0.55,
        "stonetower": 0.55
      },
      "crossbowman": {
        "hero": 1.5,
        "footman": 0.9,
        "archer": 1,
        "musketeer": 1,
        "knight": 2.5,
        "pikeman": 1.6,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 2.6,
        "hussar": 2.5,
        "base": 0.55,
        "boss": 1,
        "gate": 0.55,
        "ram": 0.5,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 0.55,
        "lumbermill": 0.55,
        "goldmine": 0.55,
        "quarry": 0.55,
        "barracks": 0.55,
        "archeryrange": 0.55,
        "gunsmith": 0.55,
        "stables": 0.55,
        "siegeworkshop": 0.55,
        "smithy": 0.55,
        "market": 0.55,
        "timberwall": 0.55,
        "stonewall": 0.55,
        "timbergate": 0.55,
        "stonegate": 0.55,
        "timbertower": 0.55,
        "stonetower": 0.55
      },
      "sharpshooter": {
        "hero": 1.15,
        "footman": 0.85,
        "archer": 1,
        "musketeer": 1,
        "knight": 1.2,
        "pikeman": 1,
        "swordsman": 0.85,
        "longbowman": 1,
        "crossbowman": 2.5,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1.35,
        "hussar": 1.35,
        "base": 1.12,
        "boss": 1,
        "gate": 1.68,
        "ram": 0.5,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1.12,
        "lumbermill": 1.12,
        "goldmine": 1.12,
        "quarry": 1.12,
        "barracks": 1.12,
        "archeryrange": 1.12,
        "gunsmith": 1.12,
        "stables": 1.12,
        "siegeworkshop": 1.12,
        "smithy": 1.12,
        "market": 1.12,
        "timberwall": 1.12,
        "stonewall": 1.12,
        "timbergate": 1.68,
        "stonegate": 1.68,
        "timbertower": 1.12,
        "stonetower": 1.12
      },
      "grenadier": {
        "hero": 1,
        "footman": 1,
        "archer": 0.5,
        "musketeer": 0.5,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 0.5,
        "crossbowman": 0.5,
        "sharpshooter": 0.5,
        "grenadier": 0.5,
        "lancer": 1,
        "hussar": 1,
        "base": 2.1,
        "boss": 1,
        "gate": 1.68,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 2.1,
        "lumbermill": 2.1,
        "goldmine": 2.1,
        "quarry": 2.1,
        "barracks": 2.1,
        "archeryrange": 2.1,
        "gunsmith": 2.1,
        "stables": 2.1,
        "siegeworkshop": 2.1,
        "smithy": 2.1,
        "market": 2.1,
        "timberwall": 1.12,
        "stonewall": 1.12,
        "timbergate": 1.68,
        "stonegate": 1.68,
        "timbertower": 1.12,
        "stonetower": 1.12
      },
      "lancer": {
        "hero": 1,
        "footman": 1,
        "archer": 1.35,
        "musketeer": 1.35,
        "knight": 1.05,
        "pikeman": 1,
        "swordsman": 1.1,
        "longbowman": 1.35,
        "crossbowman": 1,
        "sharpshooter": 1.35,
        "grenadier": 1.35,
        "lancer": 1,
        "hussar": 1,
        "base": 1.05,
        "boss": 1,
        "gate": 2.1,
        "ram": 1.4,
        "catapult": 1.6,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1.05,
        "lumbermill": 1.05,
        "goldmine": 1.05,
        "quarry": 1.05,
        "barracks": 1.05,
        "archeryrange": 1.05,
        "gunsmith": 1.05,
        "stables": 1.05,
        "siegeworkshop": 1.05,
        "smithy": 1.05,
        "market": 1.05,
        "timberwall": 1.05,
        "stonewall": 1.05,
        "timbergate": 2.1,
        "stonegate": 2.1,
        "timbertower": 1.05,
        "stonetower": 1.05
      },
      "hussar": {
        "hero": 1,
        "footman": 1,
        "archer": 2,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 2,
        "crossbowman": 2,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1.05,
        "boss": 1,
        "gate": 2.1,
        "ram": 1,
        "catapult": 2,
        "builder": 2,
        "cart": 2,
        "caravan": 2,
        "farm": 1.05,
        "lumbermill": 1.05,
        "goldmine": 1.05,
        "quarry": 1.05,
        "barracks": 1.05,
        "archeryrange": 1.05,
        "gunsmith": 1.05,
        "stables": 1.05,
        "siegeworkshop": 1.05,
        "smithy": 1.05,
        "market": 1.05,
        "timberwall": 1.05,
        "stonewall": 1.05,
        "timbergate": 2.1,
        "stonegate": 2.1,
        "timbertower": 1.05,
        "stonetower": 1.05
      },
      "hero": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1.4,
        "boss": 1,
        "gate": 2.1,
        "ram": 1.4,
        "catapult": 1.3,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1.4,
        "lumbermill": 1.4,
        "goldmine": 1.4,
        "quarry": 1.4,
        "barracks": 1.4,
        "archeryrange": 1.4,
        "gunsmith": 1.4,
        "stables": 1.4,
        "siegeworkshop": 1.4,
        "smithy": 1.4,
        "market": 1.4,
        "timberwall": 1.4,
        "stonewall": 1.4,
        "timbergate": 2.1,
        "stonegate": 2.1,
        "timbertower": 1.4,
        "stonetower": 1.4
      },
      "base": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "boss": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "gate": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "ram": {
        "hero": 0.1,
        "footman": 0.1,
        "archer": 0.1,
        "musketeer": 0.1,
        "knight": 0.1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 0.1,
        "crossbowman": 0.1,
        "sharpshooter": 0.1,
        "grenadier": 0.1,
        "lancer": 0.1,
        "hussar": 0.1,
        "base": 2.5,
        "boss": 0.1,
        "gate": 6,
        "ram": 0.5,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 2.5,
        "lumbermill": 2.5,
        "goldmine": 2.5,
        "quarry": 2.5,
        "barracks": 2.5,
        "archeryrange": 2.5,
        "gunsmith": 2.5,
        "stables": 2.5,
        "siegeworkshop": 2.5,
        "smithy": 2.5,
        "market": 2.5,
        "timberwall": 2.5,
        "stonewall": 2.5,
        "timbergate": 1.35,
        "stonegate": 1.35,
        "timbertower": 2.5,
        "stonetower": 2.5
      },
      "catapult": {
        "hero": 0.4,
        "footman": 0.7,
        "archer": 0.8,
        "musketeer": 0.8,
        "knight": 0.5,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 0.8,
        "crossbowman": 0.8,
        "sharpshooter": 0.8,
        "grenadier": 0.8,
        "lancer": 0.5,
        "hussar": 0.5,
        "base": 3,
        "boss": 0.3,
        "gate": 1.5,
        "ram": 1.2,
        "catapult": 1.5,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 3,
        "lumbermill": 3,
        "goldmine": 3,
        "quarry": 3,
        "barracks": 3,
        "archeryrange": 3,
        "gunsmith": 3,
        "stables": 3,
        "siegeworkshop": 3,
        "smithy": 3,
        "market": 3,
        "timberwall": 3,
        "stonewall": 3,
        "timbergate": 1.5,
        "stonegate": 1.5,
        "timbertower": 3,
        "stonetower": 3
      },
      "builder": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "cart": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "caravan": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 1,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "farm": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "lumbermill": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "goldmine": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "quarry": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "barracks": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "archeryrange": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "gunsmith": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "stables": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "siegeworkshop": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "smithy": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "market": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "cart": 1,
        "caravan": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1
      },
      "timberwall": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "stonewall": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "timbergate": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "stonegate": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "timbertower": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      },
      "stonetower": {
        "hero": 1,
        "footman": 1,
        "archer": 1,
        "musketeer": 1,
        "knight": 1,
        "pikeman": 1,
        "swordsman": 1,
        "longbowman": 1,
        "crossbowman": 1,
        "sharpshooter": 1,
        "grenadier": 1,
        "lancer": 1,
        "hussar": 1,
        "base": 1,
        "boss": 1,
        "gate": 1,
        "ram": 0.4,
        "catapult": 1,
        "builder": 1,
        "farm": 1,
        "lumbermill": 1,
        "goldmine": 1,
        "quarry": 1,
        "barracks": 1,
        "archeryrange": 1,
        "gunsmith": 1,
        "stables": 1,
        "siegeworkshop": 1,
        "smithy": 1,
        "market": 1,
        "timberwall": 1,
        "stonewall": 1,
        "timbergate": 1,
        "stonegate": 1,
        "timbertower": 1,
        "stonetower": 1,
        "cart": 1,
        "caravan": 1
      }
    },
    "siege": 1.5
  },
  "aiDifficulties": {
    "easy": {
      "thinkInterval": 6,
      "firstAttack": 240,
      "baseAssault": 300,
      "minAttackArmy": 16,
      "retreatHp": 0.4,
      "adapt": false,
      "tactics": false,
      "upgradeDelay": 1.4
    },
    "normal": {
      "thinkInterval": 3,
      "firstAttack": 150,
      "baseAssault": 240,
      "minAttackArmy": 12,
      "retreatHp": 0.3,
      "adapt": true,
      "tactics": true,
      "upgradeDelay": 1
    },
    "hard": {
      "thinkInterval": 1.5,
      "firstAttack": 100,
      "baseAssault": 160,
      "minAttackArmy": 10,
      "retreatHp": 0.35,
      "adapt": true,
      "tactics": true,
      "upgradeDelay": 0.7
    }
  },
  "planner": {
    "seatProfiles": ["steady", "vanguard", "duelist", "raider"],
    "profiles": {
      "steady": { "composition": "otherComposition", "training": "rallyOpening", "craft": "armor", "firstBarracksDelay": 180, "laterBarracksDelay": 480, "keepDelayOffset": 0 },
      "vanguard": { "composition": "teamOneComposition", "training": "rallyOpening", "craft": "armor", "firstBarracksDelay": 180, "laterBarracksDelay": 480, "keepDelayOffset": 15 },
      "duelist": { "composition": "teamTwoComposition", "training": "cleaveOpening", "craft": "sword", "firstBarracksDelay": 60, "laterBarracksDelay": 480, "keepDelayOffset": 30 },
      "raider": { "composition": "otherComposition", "training": "rallyOpening", "craft": "armor", "firstBarracksDelay": 180, "laterBarracksDelay": 300, "keepDelayOffset": 45 }
    },
    "trainingOrders": {
      "rallyOpening": ["rally", "wind", "discipline", "resilience", "cleave", "inspiration", "martial", "ultimate"],
      "cleaveOpening": ["cleave", "martial", "wind", "rally", "resilience", "discipline", "inspiration", "ultimate"]
    },
    "openingStructures": ["forest", "quarry", "crafting"],
    "goals": { "economy": 100, "army": 60, "keepTier": 80 },
    "goalMargin": 0.25,
    "taskPatience": 2,
    "waitCap": 600,
    "intervalHold": 40,
    "keepSaveLead": 45,
    "resourcePrice": { "gold": 0.01, "wood": 0.02, "ore": 0.02 },
    "limits": {
      "easy": { "maxDepth": 6, "maxNodes": 200, "reactionDelay": 4 },
      "normal": { "maxDepth": 8, "maxNodes": 600, "reactionDelay": 2 },
      "hard": { "maxDepth": 10, "maxNodes": 1500, "reactionDelay": 0.5 }
    }
  },
  "productionIntervals": [
    0,
    10,
    15,
    20,
    30
  ],
  "tuning": {
    "terrain": {
      "maxSlopeDegrees": 35,
      "maxWaterDepth": 0.6
    },
    "combat": {
      "chargeMultiplier": 1.8,
      "warcryMultiplier": 1.2,
      "warcryDamagePerRank": 0.1,
      "rallyAttackSpeedPerRank": 0.08,
      "standfastReduction": 0.2,
      "standfastReductionPerRank": 0.05,
      "retreatSpeedMultiplier": 1.15,
      "bossXpFraction": 0.025,
      "frontalCosThreshold": 0.45,
      "shieldFactor": 0.5,
      "bossAwareness": 11,
      "defaultAwareness": 13,
      "acquireRangeMargin": 4,
      "returnCooldown": 0.75,
      "meleeReach": 2.5,
      "commandAuraRadius": 18,
      "commandAuraDamagePerRank": 0.05,
      "chargeTravelMinimum": 8,
      "targetRetentionMultiplier": 1.7,
      "targetPriorityBias": 30,
      "garrisonAwarenessBonus": 1,
      "holdAwarenessBonus": 1,
      "maxTravelDistance": 12,
      "slotGap": 0.15,
      "slotPitch": 1.7,
      "slotRingSpacing": 1.6,
      "slotMaxRings": 6,
      "slotStructureArc": 0.3,
      "crowdPenalty": 1.5,
      "slotSettleDistance": 0.3
    },
    "hero": {
      "baseHpPerTier": 0.25,
      "heroStatsPerLevel": 0.025,
      "unitStatsPerTier": 0.08,
      "resilienceHpPerRank": 0.1,
      "disciplineHpPerRank": 0.05,
      "inspirationDamagePerRank": 0.05,
      "martialDamagePerRank": 0.08,
      "martialAttackSpeedPerRank": 0.05,
      "resilienceRegenPerRank": 1,
      "vitalityHpPerRank": 250,
      "warfareRangedDamagePerRank": 5,
      "warfareMeleeDamagePerRank": 15,
      "baseRegenMultiplier": 8,
      "baseRegenRadius": 19,
      "meleeDamageMultiplier": 3,
      "levelsPerTier": 10
    },
    "abilities": {
      "windHealBase": 0.25,
      "windHealPerRank": 0.05,
      "windEffectRadius": 3,
      "cleaveDamageBase": 1.6,
      "cleaveDamagePerRank": 0.4,
      "ultimateHeroHeal": 0.4,
      "ultimateTroopHeal": 0.25,
      "rallyCohesionPerRank": 5
    },
    "items": {
      "manaPotionCost": 120,
      "manaPotionRestoreFraction": 0.5,
      "trainingGoldPerRank": 200,
      "trainingOrePerRank": 30,
      "maxTrainingRank": 3
    },
    "skills": {
      "firstAbilitySlots": 1,
      "secondAbilitySlots": 2,
      "secondAbilityLevel": 5,
      "thirdAbilityLevel": 12,
      "levelPerRank": 3,
      "maxActiveAbilities": 3
    },
    "regiments": {
      "disciplineRecoveryPerRank": 0.4,
      "movingDestinationThreshold": 0.75,
      "heroCohesionRadius": 16
    },
    "steering": {
      "separationDistanceFactor": 0.8,
      "separationPushFactor": 0.3,
      "lateralGain": 0.8,
      "gateSlideFraction": 0.6,
      "stuckTicksBeforeReroute": 12,
      "stuckProgressEpsilon": 0.02,
      "overlapFloor": 0.95,
      "separationIterations": 4,
      "separationMaxStep": 0.3,
      "rangedSpacingFactor": 1.5,
      "holdInertia": 3,
      "turnRate": 8,
      "arrivalSlowDistance": 1.5,
      "arrivalMinSpeed": 0.4,
      "marchFaceMinStep": 0.25,
      "fightFaceDistance": 2
    },
    "support": {
      "enemyDistance": 29
    },
    "gates": {
      "garrisonDistance": 17,
      "autoOpenReach": 14,
      "passageHalfDepth": 3,
      "passageMargin": 1
    },
    "world": {
      "merchantGold": 250,
      "startingReserve": 50
    },
    "ai": {
      "teamOneComposition": { "footman": 3, "archer": 1, "musketeer": 0, "knight": 0, "ram": 1, "catapult": 1 },
      "teamTwoComposition": { "footman": 2, "archer": 0, "musketeer": 2, "knight": 0, "ram": 1, "catapult": 1 },
      "otherComposition": { "footman": 1, "archer": 2, "musketeer": 0, "knight": 1, "ram": 1, "catapult": 1 },
      "cavalryAdaptThreshold": 2,
      "cavalryAdaptComposition": { "footman": 2, "archer": 0, "musketeer": 2, "knight": 0, "ram": 1, "catapult": 1 },
      "rangedAdaptThreshold": 3,
      "rangedAdaptComposition": { "footman": 2, "archer": 1, "musketeer": 0, "knight": 1, "ram": 1, "catapult": 1 },
      "infantryAdaptThreshold": 4,
      "infantryAdaptComposition": { "footman": 2, "archer": 2, "musketeer": 0, "knight": 0, "ram": 1, "catapult": 1 },
      "siegeEngineCap": 2,
      "siegeGoldThreshold": 500,
      "siegeArmyMinimum": 10,
      "ramRegiment": 3,
      "artilleryRegiment": 4,
      "artilleryRearOffset": 24,
      "siegeEscortLead": 3,
      "siegeEscortRelease": 12,
      "fallbackInterval": 30,
      "visionRadius": 35,
      "defenseVisionRadius": 25,
      "factResourceBand": 250,
      "factStrengthBand": 5,
      "factArriveRadius": 15,
      "maxResourceTier": 3,
      "waveResourceFactor": 3,
      "productionSafetyFactor": 0.85,
      "productionIncomeSafetyFactor": 0.9,
      "earlyBarracksSeat": 2,
      "earlyBarracksSeatDelay": 60,
      "earlyBarracksDefaultDelay": 180,
      "lateBarracksSeat": 3,
      "lateBarracksSeatDelay": 300,
      "lateBarracksDefaultDelay": 480,
      "craftingTierTwo": 2,
      "craftingTierTwoDelay": 360,
      "maxBaseTier": 4,
      "basePrerequisiteTier": 2,
      "baseTierDelay": 180,
      "seatUpgradeDelay": 15,
      "productionReserveFloor": 90,
      "lowGoldProductionThreshold": 120,
      "craftDelay": 180,
      "craftGoldThreshold": 350,
      "craftWoodThreshold": 120,
      "craftOreThreshold": 140,
      "heroHealThreshold": 0.7,
      "rallyTriggerRadius": 12,
      "resupplyInjuryRadius": 18,
      "resupplyHealthThreshold": 0.7,
      "resupplyEnemyRadius": 29,
      "siegeRangedMinimum": 2,
      "siegeEnemyRadius": 25,
      "towerPrerequisiteTier": 2,
      "towerGoldThreshold": 1600,
      "territoryBarracksGoldThreshold": 600,
      "retreatBaseFactor": 0.9,
      "regimentOffset": 8
    },
    "economy": {
      "musketeerBarracksTier": 2,
      "knightBarracksTier": 3,
      "ramKeepTier": 2,
      "catapultKeepTier": 3
    },
    "siege": {
      "rankFiles": 3,
      "ramPassageClearRadius": 8,
      "artillery": {
        "catapult": {
          "minRange": 12,
          "area": 3,
          "flightTime": 1,
          "flightTimePerMetre": 0.035,
          "arcHeightPerMetre": 0.3,
          "launchHeight": 2.5,
          "towerMultiplier": 2
        }
      },
      "thrown": {
        "grenadier": {
          "area": 2.2,
          "flightTime": 0.6,
          "flightTimePerMetre": 0.04,
          "arcHeightPerMetre": 0.35,
          "launchHeight": 2
        }
      }
    }
  },
  "kingdom": {
    "hero": {
      "hp": 750,
      "damage": 40,
      "meleeDamageMultiplier": 2.5
    },
    "ram": {
      "speed": 1
    },
    "catapult": {
      "damage": 235.7,
      "cooldown": 15,
      "setUp": 8,
      "packUp": 5,
      "groundShare": 0.25,
      "garrisonShare": 0.33
    },
    "garrison": {
      "wallPlaces": 2,
      "reach": 8,
      "strength": 2.5,
      "cover": 0.92,
      "stoneCover": 0.35
    },
    "sweep": {
      "share": 0.8,
      "sharePerRank": 0.1
    },
    "shop": {
      "priceFactor": 2,
      "beside": 9,
      "aiSpare": 400
    },
    "start": {
      "gold": 400,
      "wood": 300,
      "ore": 100
    },
    "home": {
      "hero": 16,
      "muster": 26,
      "retreat": 20
    },
    "builderBeside": 3,
    "summonReach": 16,
    "keg": {
      "price": {
        "gold": 20,
        "wood": 0,
        "ore": 100
      },
      "setSeconds": 8,
      "damage": 300,
      "radius": 4,
      "stoneShare": 0.5
    },
    "escort": {
      "gap": 7,
      "room": 4,
      "near": 12,
      "leash": 25
    },
    "sight": {
      "attackSeconds": 2,
      "unfinished": 10,
      "rangeMargin": 5,
      "radius": {
        "hero": 45,
        "footman": 38,
        "archer": 38,
        "musketeer": 38,
        "knight": 38,
        "pikeman": 38,
        "swordsman": 38,
        "longbowman": 38,
        "crossbowman": 38,
        "sharpshooter": 38,
        "grenadier": 38,
        "lancer": 38,
        "hussar": 38,
        "ram": 38,
        "catapult": 47,
        "builder": 28,
        "cart": 28,
        "caravan": 28,
        "base": 45,
        "farm": 34,
        "lumbermill": 34,
        "goldmine": 34,
        "quarry": 34,
        "barracks": 34,
        "archeryrange": 34,
        "gunsmith": 34,
        "stables": 34,
        "siegeworkshop": 34,
        "smithy": 34,
        "market": 34,
        "gate": 34,
        "timbergate": 34,
        "stonegate": 34,
        "timbertower": 55,
        "stonetower": 55,
        "timberwall": 12,
        "stonewall": 12
      }
    },
    "buildings": {
      "keep": {
        "cost": {
          "gold": 300,
          "wood": 300,
          "ore": 0
        },
        "work": 60
      },
      "farm": {
        "cost": {
          "gold": 0,
          "wood": 60,
          "ore": 0
        },
        "work": 20
      },
      "lumbermill": {
        "cost": {
          "gold": 0,
          "wood": 80,
          "ore": 0
        },
        "work": 25
      },
      "goldmine": {
        "cost": {
          "gold": 0,
          "wood": 100,
          "ore": 0
        },
        "work": 30
      },
      "quarry": {
        "cost": {
          "gold": 0,
          "wood": 100,
          "ore": 0
        },
        "work": 30
      },
      "barracks": {
        "cost": {
          "gold": 120,
          "wood": 80,
          "ore": 0
        },
        "work": 35
      },
      "archeryrange": {
        "cost": {
          "gold": 140,
          "wood": 80,
          "ore": 0
        },
        "work": 35
      },
      "gunsmith": {
        "cost": {
          "gold": 180,
          "wood": 80,
          "ore": 60
        },
        "work": 40
      },
      "stables": {
        "cost": {
          "gold": 200,
          "wood": 80,
          "ore": 0
        },
        "work": 40
      },
      "siegeworkshop": {
        "cost": {
          "gold": 250,
          "wood": 100,
          "ore": 60
        },
        "work": 45
      },
      "workshop": {
        "cost": {
          "gold": 80,
          "wood": 100,
          "ore": 30
        },
        "work": 35
      },
      "market": {
        "cost": {
          "gold": 180,
          "wood": 100,
          "ore": 0
        },
        "work": 40
      }
    },
    "branches": {
      "barracks": { "pikeman": { "kind": "pikeman" }, "swordsman": { "kind": "swordsman" } },
      "archeryrange": { "longbowman": { "kind": "longbowman" }, "crossbowman": { "kind": "crossbowman" } },
      "gunsmith": { "sharpshooter": { "kind": "sharpshooter" }, "grenadier": { "kind": "grenadier" } },
      "stables": { "lancer": { "kind": "lancer" }, "hussar": { "kind": "hussar" } }
    },
    "elite": {
      "pikeman": { "health": 1.15, "damage": 1.1, "secondRow": 1.2 },
      "swordsman": { "health": 1.15, "damage": 1.1 },
      "longbowman": { "health": 1.25, "damage": 1.2, "siegeEngineDamage": 2 },
      "crossbowman": { "health": 1.25, "damage": 1.2, "shooterDamage": 0.5 },
      "sharpshooter": { "health": 1.25, "damage": 1.2, "coverIgnored": 1 },
      "grenadier": { "health": 1, "damage": 1.1, "kegSetting": 0.5 },
      "lancer": { "health": 1.03, "damage": 1.2 },
      "hussar": { "health": 1.25, "damage": 1.2, "plunder": 1.5 }
    },
    "training": {
      "footman": {
        "cost": {
          "gold": 25,
          "wood": 25,
          "ore": 0
        },
        "time": 12
      },
      "archer": {
        "cost": {
          "gold": 20,
          "wood": 40,
          "ore": 0
        },
        "time": 12
      },
      "musketeer": {
        "cost": {
          "gold": 30,
          "wood": 10,
          "ore": 40
        },
        "time": 15
      },
      "knight": {
        "cost": {
          "gold": 40,
          "wood": 30,
          "ore": 50
        },
        "time": 20
      },
      "pikeman": {
        "cost": {
          "gold": 25,
          "wood": 55,
          "ore": 0
        },
        "time": 15
      },
      "swordsman": {
        "cost": {
          "gold": 30,
          "wood": 10,
          "ore": 60
        },
        "time": 15
      },
      "longbowman": {
        "cost": {
          "gold": 25,
          "wood": 55,
          "ore": 0
        },
        "time": 15
      },
      "crossbowman": {
        "cost": {
          "gold": 30,
          "wood": 70,
          "ore": 0
        },
        "time": 15
      },
      "sharpshooter": {
        "cost": {
          "gold": 30,
          "wood": 0,
          "ore": 70
        },
        "time": 18
      },
      "grenadier": {
        "cost": {
          "gold": 30,
          "wood": 0,
          "ore": 70
        },
        "time": 18
      },
      "lancer": {
        "cost": {
          "gold": 40,
          "wood": 30,
          "ore": 80
        },
        "time": 22
      },
      "hussar": {
        "cost": {
          "gold": 20,
          "wood": 60,
          "ore": 0
        },
        "time": 18
      },
      "ram": {
        "cost": {
          "gold": 20,
          "wood": 160,
          "ore": 0
        },
        "time": 25
      },
      "catapult": {
        "cost": {
          "gold": 40,
          "wood": 160,
          "ore": 80
        },
        "time": 35
      },
      "builder": {
        "cost": {
          "gold": 30,
          "wood": 0,
          "ore": 0
        },
        "time": 12
      }
    },
    "levels": {
      "barracks": {
        "2": {
          "cost": {
            "gold": 50,
            "wood": 40,
            "ore": 10
          },
          "time": 30
        },
        "3": {
          "cost": {
            "gold": 100,
            "wood": 80,
            "ore": 20
          },
          "time": 45
        }
      },
      "archeryrange": {
        "2": {
          "cost": {
            "gold": 60,
            "wood": 40,
            "ore": 10
          },
          "time": 30
        },
        "3": {
          "cost": {
            "gold": 120,
            "wood": 80,
            "ore": 20
          },
          "time": 45
        }
      },
      "gunsmith": {
        "2": {
          "cost": {
            "gold": 90,
            "wood": 30,
            "ore": 30
          },
          "time": 30
        },
        "3": {
          "cost": {
            "gold": 180,
            "wood": 60,
            "ore": 60
          },
          "time": 45
        }
      },
      "stables": {
        "2": {
          "cost": {
            "gold": 70,
            "wood": 40,
            "ore": 30
          },
          "time": 30
        },
        "3": {
          "cost": {
            "gold": 140,
            "wood": 80,
            "ore": 60
          },
          "time": 45
        }
      }
    },
    "tiers": {
      "2": {
        "cost": {
          "gold": 350,
          "wood": 250,
          "ore": 100
        },
        "time": 90
      },
      "3": {
        "cost": {
          "gold": 900,
          "wood": 300,
          "ore": 100
        },
        "time": 90
      }
    },
    "trade": {
      "caravans": 1,
      "stagger": 2,
      "replaceSeconds": 60,
      "load": 80,
      "loadSeconds": 4,
      "sellSeconds": 4,
      "base": -0.1,
      "per": 55,
      "cap": 500,
      "worth": {
        "wood": 1,
        "ore": 1.5
      },
      // Metres. The merchant's safe area; how far from its middle, where his building (8 by 6) stands, a Caravan sells: the hero trades
      // farther out, at `shop.beside`, with room between them.
      "safeRadius": 15,
      "beside": 6.5,
      // The fence on its rim (docs/trading-post-fence.md): the client builds it by the same numbers.
      "fence": { "opening": 6, "piece": 3, "thickness": 0.3 },
      // In a yard (a Map's `kingdomYard`): how far to the right of the path a Caravan keeps, the room between two who stand in line, how many seconds one
      // waits for the next to move on before it pushes by, and how many metres longer a trip through both gates may be than one that turns round.
      "yard": { "lane": 1, "room": 0.6, "patience": 15, "detour": 60 }
    },
    "cards": {
      "confirmSeconds": 3
    },
    "unfinishedHealth": 0.1,
    "work": {
      "reach": 1.5,
      "standOff": 0.4,
      "rates": [
        1,
        0.6,
        0.4,
        0.3,
        0.2
      ],
      "moreWorkRadius": 40,
      "stuckSeconds": 10,
      "repairCost": 0.35,
      "repairQuiet": 3
    },
    "walls": {
      "thickness": 1.5,
      "pieceLength": 8,
      "snap": 2.5,
      "minLength": 2,
      "maxLength": 120,
      "unevenLimit": 3,
      "stoneTier": 2,
      "timber": {
        "price": {
          "gold": 1,
          "wood": 1,
          "ore": 0
        },
        "work": 6
      },
      "stone": {
        "price": {
          "gold": 0,
          "wood": 1,
          "ore": 2
        },
        "work": 12
      }
    },
    "gates": {
      "width": 8,
      "opening": 6,
      "slide": 3,
      "timber": {
        "cost": {
          "gold": 0,
          "wood": 80,
          "ore": 0
        },
        "work": 20
      },
      "stone": {
        "cost": {
          "gold": 0,
          "wood": 40,
          "ore": 80
        },
        "work": 35
      }
    },
    "towers": {
      "size": 5,
      "capacity": 4,
      "timber": {
        "cost": {
          "gold": 0,
          "wood": 80,
          "ore": 0
        },
        "work": 15
      },
      "stone": {
        "cost": {
          "gold": 0,
          "wood": 40,
          "ore": 80
        },
        "work": 25
      }
    },
    "siege": {
      "timberMelee": 0.032,
      "searchSeconds": 0.5,
      "rethinkSeconds": 2.5,
      "betterWay": 0.7,
      "engageRange": 16,
      "standBack": 5
    },
    "placement": {
      "margin": 1,
      "treeSeconds": 2,
      "lane": 4,
      "unevenLimit": 1.5,
      "depositSnap": 12,
      "woodsReach": 15,
      "treesNeeded": 5,
      "treesReach": 12,
      "millSnap": 6
    },
    "goods": {
      "rate": {
        "gold": 3.6,
        "wood": 3.6,
        "ore": 2.4
      },
      "workers": {
        "shares": [0.5, 0.75, 1],
        "noticeSeconds": 20
      },
      "limit": 200,
      "load": 50,
      "loadSeconds": 2,
      "unloadSeconds": 2,
      // Those a producer starts with; the most it may have, the hired ones too; the price of one more.
      // Eight are the owner's limit (2026-12-27). A round of a Cart at 3.4 m/s over a way of d metres is 2 x d / 3.4 + 2 + 2 s, and eight
      // bring 8 x 50 in it. So a fully manned mine or mill (3.6 a second) is carried from up to 182 m and a quarry (2.4) from up to 276 m;
      // farther out the store fills and work stops now and then. A seat's own Deposits and Woods (78 to 111 m on both Maps) are well within.
      // A neighbour's are 539 to 676 m off: there eight Carts carry 1.0 to 1.2 a second, 28 to 35% of the 3.6 and 42 to 50% of the 2.4.
      "carts": 1,
      "cartLimit": 8,
      "cartPrice": {
        "gold": 0,
        "wood": 50,
        "ore": 0
      },
      "cartStagger": 3,
      "replaceSeconds": 30,
      "reach": 2.5,
      "stuckSeconds": 4,
      "lookSeconds": 3,
      "attackedNotice": 20
    },
    "food": {
      "start": 100,
      "capacity": 200,
      "farm": 120,
      "eats": { "builder": 10, "footman": 8, "archer": 8, "musketeer": 8, "knight": 12, "pikeman": 8, "swordsman": 8, "longbowman": 8, "crossbowman": 8, "sharpshooter": 8, "grenadier": 8, "lancer": 12, "hussar": 12, "ram": 16, "catapult": 16 },
      "hungerLoss": 0.005,
      "hungerFloor": 0.25,
      "recovery": 0.005,
      "warning": 45,
      "noticeSeconds": 60
    },
    "troops": {
      "max": 50,
      "builders": 30,
      "queue": 10
    },
    "plunder": {
      "keepStock": 0.5,
      "buildingCost": 0.25
    },
    "strikeBack": { "answer": 8, "answerSeconds": 4, "way": 5 },
    "ai": {
      "thinkScale": 1,
      "stepGap": 3,
      "retrySeconds": 45,
      "sitesPerThink": 2,
      "saveShare": 1,
      "smallShare": 0.05,
      "jamSeconds": 30,
      "raid": { "heroFar": 40, "hurtFar": 12, "regimentFar": 80 },
      "difficulty": {
        "easy": { "delay": 4, "builders": 2, "army": 0.5, "rams": 1, "farms": 3, "spare": [1, 1, 2], "workers": { "gold": 2, "wood": 2, "ore": 1 },
          "attack": { "first": 900, "late": 2100, "size": 9, "growth": 3, "guard": 3, "rest": 240 }, "raid": { "from": 1020, "every": 600, "size": 3 } },
        "normal": { "delay": 1, "builders": 3, "army": 0.95, "rams": 1, "farms": 7, "spare": [1, 2, 3], "workers": { "gold": 3, "wood": 3, "ore": 2 },
          "attack": { "first": 660, "late": 1440, "size": 10, "growth": 10, "guard": 5, "rest": 60 }, "raid": { "from": 780, "every": 300, "size": 3 } },
        "hard": { "delay": 0, "builders": 4, "army": 1, "rams": 2, "farms": 8, "spare": [1, 2, 4], "workers": { "gold": 3, "wood": 3, "ore": 3 },
          "attack": { "first": 480, "late": 1200, "size": 12, "growth": 12, "guard": 5, "rest": 45 }, "raid": { "from": 600, "every": 150, "size": 4 } }
      },
      "staff": { "first": 3, "muchWood": [250, 500, 600], "queue": 2, "ahead": 30, "farmCrew": 2, "shortSeconds": 90, "moveSeconds": 15, "fear": 40, "army": 5 },
      "minArmy": [6, 12, 30],
      "rich": { "gold": 800, "riders": 3 },
      "trade": { "reserve": { "wood": 300, "ore": 300 } },
      "defend": {
        "near": 28, "reach": 150, "party": 35, "value": { "keep": 3, "worker": 2, "building": 2, "defence": 1 },
        "keepReach": 60, "keepForce": 4, "keepOdds": 1, "quiet": 8, "odds": 0.5, "stand": 50, "moved": 10, "again": 15,
        "army": 6, "chaseOdds": 0.5, "chaseSeconds": 90, "finishSeconds": 240, "towerMen": 4, "perTower": 2, "towerSpare": 3, "besideGate": 14, "menders": 2
      },
      "party": {
        "scoutLead": 240, "scouts": 2, "lookFrom": 48, "seenFrom": 25, "stay": 30, "again": 60, "escort": 3, "escortFor": 180, "escortSeconds": 180,
        "raidSeconds": 90, "fear": 35, "dare": 1.2, "hunt": 45, "chase": 20, "reorder": 12
      },
      "call": { "every": 25, "most": 20, "townMost": 60, "gap": 22, "reach": 90, "fight": 14, "town": 30, "pace": 3, "slack": 2 },
      "war": {
        "siegeWorth": 0, "forget": 420, "body": 45, "perMetres": 50, "perStrength": 0.25, "perBuilding": 0.1, "perFailure": 2.5, "failures": 2, "perTurn": 0.5, "walled": 10, "same": 4, "keepTo": 900,
        "patience": 100, "fullPatience": 240, "half": 0.35, "whole": 0.65, "assumed": 0.5, "asideSeconds": 45, "many": 0.35, "most": 0.75, "few": 0.1, "least": 0.7, "fewest": 7, "leg": 32, "legSeconds": 15, "slack": 1.6, "together": 15, "before": 78, "gatherAt": 66, "gatherSeconds": 40,
        "planSeconds": 20, "marchSeconds": 120, "fightSeconds": 480, "setUpWait": 30, "clearWait": 90, "holdOff": 32, "kegWorth": 30, "kegFrom": 60, "kegStand": 10, "kegSeconds": 90, "kegBehind": 25, "gunReach": 60, "gateTower": 14, "stuck": 60, "arrive": 40, "backWithin": 45, "homeWithin": 90, "heroNear": 90, "heroWell": 0.7,
        "look": 55, "meet": 38, "notice": 0.12, "hunt": 40, "chase": 15, "moved": 10, "again": 15, "town": 125, "retreat": 0.5, "spent": 0.3, "sure": 2, "stronger": 1.4,
        "inTown": { "hunt": 10, "notice": 0.3 }, "breach": 20, "lateStorm": 1.5, "quickStorm": 15, "keepWorth": 3, "goOn": 0.45, "rank": { "shutKeep": 60, "producer": 10, "troops": 15, "other": 30, "shut": 40, "noWay": 90, "same": 15 }
      },
      "town": {
        "near": 10,
        "far": 45,
        "reach": 49,
        "farReach": 130,
        "lane": 8,
        "gap": 4,
        "muster": 8,
        "woodsFar": 200,
        "reserve": ["siegeworkshop"]
      },
      "ring": {
        "radius": 53,
        "radii": [53, 57, 50, 62],
        "corners": 12,
        "gateMerge": 30,
        "partialAbove": 0.3,
        "patience": 470
      },
      // A level is ordered, and its price set aside from training, only with this many troops (times the difficulty's `army`) and no enemy at home.
      "upgrade": { "army": 12 },
      "profiles": [
        { "first": "stables", "second": "gunsmith",
          "branches": { "barracks": "pikeman", "archeryrange": "crossbowman", "gunsmith": "sharpshooter", "stables": "hussar" },
          "mix": { "footman": 2, "pikeman": 2, "archer": 1, "crossbowman": 2, "musketeer": 1, "sharpshooter": 1, "knight": 1, "hussar": 2, "catapult": 1 } },
        { "first": "gunsmith", "second": "stables",
          "branches": { "barracks": "swordsman", "archeryrange": "longbowman", "gunsmith": "grenadier", "stables": "lancer" },
          "mix": { "footman": 1, "swordsman": 2, "archer": 1, "longbowman": 2, "musketeer": 2, "grenadier": 2, "knight": 1, "lancer": 1, "catapult": 1 } },
        { "first": "stables", "second": "gunsmith",
          "branches": { "barracks": "swordsman", "archeryrange": "crossbowman", "gunsmith": "grenadier", "stables": "hussar" },
          "mix": { "footman": 1, "swordsman": 2, "archer": 2, "crossbowman": 2, "musketeer": 1, "grenadier": 1, "knight": 1, "hussar": 2, "catapult": 1 } },
        { "first": "gunsmith", "second": "stables",
          "branches": { "barracks": "pikeman", "archeryrange": "longbowman", "gunsmith": "sharpshooter", "stables": "lancer" },
          "mix": { "footman": 2, "pikeman": 3, "archer": 1, "longbowman": 1, "musketeer": 1, "sharpshooter": 2, "knight": 1, "lancer": 1, "catapult": 1 } }
      ],
      "order": [
        { "build": "lumbermill", "count": 1 },
        { "build": "goldmine", "count": 1 },
        { "builders": 2 },
        { "build": "barracks", "count": 1 },
        { "build": "farm", "count": 1 },
        { "build": "quarry", "count": 1 },
        { "troops": 6 },
        { "builders": 3 },
        { "tier": 2, "keep": true },
        { "build": "market", "count": 1, "keep": true },
        { "build": "siegeworkshop", "count": 1, "keep": true },
        { "build": "market", "count": 3, "surplus": { "wood": 600, "gold": 300 } },
        { "build": "lumbermill", "count": 2 },
        { "builders": 4 },
        { "build": "first", "count": 1 },
        { "build": "archeryrange", "count": 1 },
        { "build": "second", "count": 1 },
        { "tier": 3 },
        { "walls": true, "keep": true },
        { "towers": true, "atTier": 3 },
        { "build": "workshop", "count": 1, "atTier": 3 },
        { "build": "market", "count": 2, "atTier": 3 },
        { "build": "goldmine", "count": 2, "atTier": 3 }
      ]
    }
  }
} as const;

export default defaultBalance;
