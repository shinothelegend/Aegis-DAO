'use client';

import React, { useState, useEffect } from 'react';
import { 
  useAccount, 
  useConnect, 
  useDisconnect, 
  useWriteContract, 
  usePublicClient 
} from 'wagmi';
import { injected } from 'wagmi/connectors';
import { parseEther, formatEther } from 'viem';
import { Identity, Group, generateProof } from '@semaphore-protocol/core';
import { 
  Vote, 
  Shield, 
  UserCheck, 
  Plus, 
  Coins, 
  Zap, 
  RefreshCw, 
  Layers, 
  Lock, 
  Unlock, 
  HelpCircle,
  CheckCircle,
  AlertCircle,
  EyeOff
} from 'lucide-react';

import { 
  AEGIS_DAO_ADDRESS, 
  AEGIS_DAO_ABI, 
  MOCK_ERC20_ADDRESS, 
  MOCK_ERC20_ABI, 
  MOCK_ENTRYPOINT_ADDRESS, 
  MOCK_ENTRYPOINT_ABI 
} from '../config';
import { generatePrecommitment } from '../kohaku-helper';

export default function AegisDashboard() {
  const { address, isConnected, chainId } = useAccount();
  const { connect } = useConnect();
  const { disconnect } = useDisconnect();
  const { writeContractAsync } = useWriteContract();
  const publicClient = usePublicClient();

  // Tab Selection: 'governance' | 'shield'
  const [activeTab, setActiveTab] = useState<'governance' | 'shield'>('governance');

  // Loading States
  const [loading, setLoading] = useState<boolean>(false);
  const [proposalCount, setProposalCount] = useState<number>(0);
  const [proposals, setProposals] = useState<any[]>([]);
  const [daoMembers, setDaoMembers] = useState<bigint[]>([]);
  
  // ZK Identity States
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [identityCommitment, setIdentityCommitment] = useState<string>("");
  const [identitySecret, setIdentitySecret] = useState<string>("");
  const [isJoined, setIsJoined] = useState<boolean>(false);
  const [joining, setJoining] = useState<boolean>(false);

  // Voting Progress
  const [votingProposalId, setVotingProposalId] = useState<number | null>(null);
  const [votingStatus, setVotingStatus] = useState<string>("");

  // Create Proposal Form
  const [newProposalDesc, setNewProposalDesc] = useState<string>("");
  const [creatingProposal, setCreatingProposal] = useState<boolean>(false);

  // Shield Treasury States
  const [erc20Balance, setErc20Balance] = useState<string>("0");
  const [erc20Allowance, setErc20Allowance] = useState<string>("0");
  const [shieldAmount, setShieldAmount] = useState<string>("10");
  const [shieldStatus, setShieldStatus] = useState<string>("");
  const [isShielding, setIsShielding] = useState<boolean>(false);
  const [shieldLogs, setShieldLogs] = useState<any[]>([]);
  const [minting, setMinting] = useState<boolean>(false);

  // Load DAO and proposal data
  const loadDAOState = async () => {
    if (!publicClient) return;
    try {
      setLoading(true);
      // 1. Fetch proposal count
      const count = await publicClient.readContract({
        address: AEGIS_DAO_ADDRESS,
        abi: AEGIS_DAO_ABI,
        functionName: 'proposalCount'
      }) as bigint;
      const countNum = Number(count);
      setProposalCount(countNum);

      // 2. Fetch proposals
      const props = [];
      for (let i = 1; i <= countNum; i++) {
        const propData = await publicClient.readContract({
          address: AEGIS_DAO_ADDRESS,
          abi: AEGIS_DAO_ABI,
          functionName: 'getProposal',
          args: [BigInt(i)]
        }) as [string, bigint, bigint, boolean];

        props.push({
          id: i,
          description: propData[0],
          yesVotes: Number(propData[1]),
          noVotes: Number(propData[2]),
          isActive: propData[3]
        });
      }
      setProposals(props.reverse()); // Newest first

      // 3. Fetch DAO group members via events
      const logs = await publicClient.getLogs({
        address: AEGIS_DAO_ADDRESS,
        event: {
          type: 'event',
          name: 'MemberJoined',
          inputs: [{ type: 'uint256', name: 'commitment', indexed: true }]
        },
        fromBlock: 0n
      });

      const members = logs.map(log => log.args.commitment) as bigint[];
      setDaoMembers(members);
    } catch (err) {
      console.error("Failed to load DAO state:", err);
    } finally {
      setLoading(false);
    }
  };

  // Load ERC20 Balance and Allowance
  const loadERC20State = async () => {
    if (!publicClient || !address) return;
    try {
      const bal = await publicClient.readContract({
        address: MOCK_ERC20_ADDRESS,
        abi: MOCK_ERC20_ABI,
        functionName: 'balanceOf',
        args: [address]
      }) as bigint;
      setErc20Balance(formatEther(bal));

      const allowance = await publicClient.readContract({
        address: MOCK_ERC20_ADDRESS,
        abi: MOCK_ERC20_ABI,
        functionName: 'allowance',
        args: [address, MOCK_ENTRYPOINT_ADDRESS]
      }) as bigint;
      setErc20Allowance(formatEther(allowance));
    } catch (err) {
      console.error("Failed to load ERC20 state:", err);
    }
  };

  // Generate ZK Identity locally
  const generateZKIdentity = () => {
    const newIdentity = new Identity();
    setIdentity(newIdentity);
    setIdentityCommitment(newIdentity.commitment.toString());
    // Single secret in Semaphore V4 represents the private key seed
    const secretHex = Buffer.from(newIdentity.privateKey).toString('hex');
    setIdentitySecret(secretHex);
    
    // Save to local storage for convenience
    localStorage.setItem('aegis_identity_private_key', secretHex);
  };

  // Load identity from storage
  const loadSavedIdentity = () => {
    const savedKey = localStorage.getItem('aegis_identity_private_key');
    if (savedKey) {
      try {
        const savedIdentity = new Identity(savedKey);
        setIdentity(savedIdentity);
        setIdentityCommitment(savedIdentity.commitment.toString());
        setIdentitySecret(savedKey);
      } catch (err) {
        console.error("Failed to load saved identity:", err);
      }
    }
  };

  // Join the Semaphore group
  const joinDAO = async () => {
    if (!identityCommitment) return;
    try {
      setJoining(true);
      const tx = await writeContractAsync({
        address: AEGIS_DAO_ADDRESS,
        abi: AEGIS_DAO_ABI,
        functionName: 'joinDAO',
        args: [BigInt(identityCommitment)]
      });
      console.log("Joined DAO Tx:", tx);
      // Wait for block verification
      setTimeout(() => {
        loadDAOState();
        setJoining(false);
      }, 4000);
    } catch (err) {
      console.error("Failed to join DAO:", err);
      setJoining(false);
    }
  };

  // Create proposal
  const handleCreateProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProposalDesc) return;
    try {
      setCreatingProposal(true);
      const tx = await writeContractAsync({
        address: AEGIS_DAO_ADDRESS,
        abi: AEGIS_DAO_ABI,
        functionName: 'createProposal',
        args: [newProposalDesc]
      });
      console.log("Create proposal Tx:", tx);
      setNewProposalDesc("");
      setTimeout(() => {
        loadDAOState();
        setCreatingProposal(false);
      }, 4000);
    } catch (err) {
      console.error("Failed to create proposal:", err);
      setCreatingProposal(false);
    }
  };

  // Cast vote using Semaphore ZK proof
  const handleVote = async (proposalId: number, voteValue: number) => {
    if (!identity) {
      alert("Please generate or load a ZK Identity first.");
      return;
    }
    if (daoMembers.length === 0) {
      alert("No registered members found. Please join the DAO first.");
      return;
    }

    // Verify membership
    const isMember = daoMembers.some(m => m.toString() === identityCommitment);
    if (!isMember) {
      alert("Your ZK identity is not registered on-chain. Please click 'Join DAO' first.");
      return;
    }

    try {
      setVotingProposalId(proposalId);
      setVotingStatus("Constructing Semaphore Group...");

      // Reconstruct the Group Merkle tree with current commitments
      const group = new Group(daoMembers);

      setVotingStatus("Generating ZK Proof in browser (SnarkJS Groth16)...");

      // Generate ZK Proof
      // generateProof parameters: generateProof(identity, group, message, scope)
      const proof = await generateProof(
        identity,
        group,
        voteValue, // message (1 for yes, 0 for no)
        proposalId // scope (proposal ID preventing double-signaling)
      );

      setVotingStatus("Submitting ZK proof anonymously to contract...");

      const pointsArray = Array.from(proof.points).map(p => BigInt(p.toString())) as [bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint];

      await writeContractAsync({
        address: AEGIS_DAO_ADDRESS,
        abi: AEGIS_DAO_ABI,
        functionName: 'vote',
        args: [
          BigInt(proposalId),
          BigInt(voteValue),
          BigInt(proof.merkleTreeDepth),
          BigInt(proof.merkleTreeRoot),
          BigInt(proof.nullifier),
          pointsArray
        ]
      });

      setVotingStatus("Success! Your vote was cast anonymously.");
      setTimeout(() => {
        setVotingProposalId(null);
        setVotingStatus("");
        loadDAOState();
      }, 3000);
    } catch (err: any) {
      console.error("Anonymous voting failed:", err);
      alert(`Anonymous voting failed: ${err.message || err}`);
      setVotingProposalId(null);
      setVotingStatus("");
    }
  };

  // Mint mock ERC20 tokens
  const mintMockTokens = async () => {
    try {
      setMinting(true);
      const tx = await writeContractAsync({
        address: MOCK_ERC20_ADDRESS,
        abi: MOCK_ERC20_ABI,
        functionName: 'faucet'
      });
      console.log("Mint tokens Tx:", tx);
      setTimeout(() => {
        loadERC20State();
        setMinting(false);
      }, 4000);
    } catch (err) {
      console.error("Failed to mint tokens:", err);
      setMinting(false);
    }
  };

  // Shield ERC20 tokens using Kohaku precommitment logic
  const handleShield = async () => {
    if (!isConnected || !address) return;
    try {
      setIsShielding(true);
      const amountWei = parseEther(shieldAmount);

      // Approve if allowance is insufficient
      if (parseFloat(erc20Allowance) < parseFloat(shieldAmount)) {
        setShieldStatus("Approving Entrypoint contract to spend tokens...");
        const approveTx = await writeContractAsync({
          address: MOCK_ERC20_ADDRESS,
          abi: MOCK_ERC20_ABI,
          functionName: 'approve',
          args: [MOCK_ENTRYPOINT_ADDRESS, amountWei]
        });
        console.log("Approve Tx:", approveTx);
        setShieldStatus("Allowance approved. Waiting for confirmation...");
        await new Promise(r => setTimeout(r, 4000));
        await loadERC20State();
      }

      setShieldStatus("Deriving Privacy Pools precommitment locally...");
      const depositIndex = Math.floor(Math.random() * 1000000);
      
      const { precommitment } = generatePrecommitment(
        0, // Account index
        depositIndex,
        MOCK_ENTRYPOINT_ADDRESS,
        chainId || 31337 // Dynamic chain ID from connected wallet, default to 31337
      );

      setShieldStatus(`Depositing and shielding ${shieldAmount} aeUSD into treasury...`);

      const depositTx = await writeContractAsync({
        address: MOCK_ENTRYPOINT_ADDRESS,
        abi: MOCK_ENTRYPOINT_ABI,
        functionName: 'deposit',
        args: [
          MOCK_ERC20_ADDRESS,
          amountWei,
          BigInt(precommitment)
        ]
      });

      console.log("Deposit/Shield Tx:", depositTx);
      setShieldStatus("Tokens shielded successfully!");

      const newLog = {
        amount: shieldAmount,
        precommitment,
        txHash: depositTx,
        timestamp: new Date().toLocaleTimeString()
      };

      const logs = [newLog, ...shieldLogs];
      setShieldLogs(logs);
      localStorage.setItem("shield_logs", JSON.stringify(logs));

      setTimeout(() => {
        setIsShielding(false);
        setShieldStatus("");
        loadERC20State();
      }, 3000);
    } catch (err: any) {
      console.error("Confidential shielding failed:", err);
      alert(`Confidential shielding failed: ${err.message || err}`);
      setIsShielding(false);
      setShieldStatus("");
    }
  };

  // Initial loads
  useEffect(() => {
    loadSavedIdentity();
    const storedLogs = localStorage.getItem("shield_logs");
    if (storedLogs) {
      setShieldLogs(JSON.parse(storedLogs));
    }
  }, []);

  useEffect(() => {
    if (publicClient) {
      loadDAOState();
      if (isConnected) {
        loadERC20State();
      }
    }
  }, [publicClient, isConnected, address]);

  // Check if identity is registered
  useEffect(() => {
    if (identityCommitment && daoMembers.length > 0) {
      const registered = daoMembers.some(m => m.toString() === identityCommitment);
      setIsJoined(registered);
    } else {
      setIsJoined(false);
    }
  }, [identityCommitment, daoMembers]);

  return (
    <div className="flex-1 flex flex-col min-h-screen">
      {/* Premium Glassmorphic Header */}
      <header className="sticky top-0 z-50 w-full bg-slate-950/75 backdrop-blur-md border-b border-slate-800/80 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-gradient-to-tr from-cyan-500 to-purple-600 rounded-xl shadow-lg shadow-cyan-500/25">
            <Shield className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
              Aegis-DAO
            </h1>
            <p className="text-xs text-cyan-400 font-mono tracking-widest uppercase">Anonymous Governance & Confidential Funding</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          {isConnected ? (
            <div className="flex items-center gap-3">
              <div className="hidden md:flex flex-col text-right font-mono text-xs">
                <span className="text-slate-400">Wallet Connected</span>
                <span className="text-slate-200">{address?.slice(0, 6)}...{address?.slice(-4)}</span>
              </div>
              <button 
                onClick={() => disconnect()}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 border border-slate-800 hover:border-red-500/50 hover:text-red-400 rounded-xl transition duration-300"
              >
                Disconnect
              </button>
            </div>
          ) : (
            <button 
              onClick={() => connect({ connector: injected() })}
              className="px-5 py-2.5 text-xs font-semibold bg-gradient-to-r from-cyan-500 to-purple-600 hover:from-cyan-400 hover:to-purple-500 text-white rounded-xl shadow-lg shadow-cyan-500/20 hover:shadow-cyan-400/30 transform hover:-translate-y-0.5 active:translate-y-0 transition duration-300"
            >
              Connect Wallet
            </button>
          )}
        </div>
      </header>

      {/* Main Dashboard Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 md:p-8 flex flex-col gap-8">
        
        {/* Banner with Stats */}
        <section className="bg-slate-900/40 border border-slate-800/60 rounded-3xl p-6 flex flex-col md:flex-row gap-6 justify-between items-center backdrop-blur-xl">
          <div className="flex flex-col gap-1">
            <h2 className="text-2xl font-extrabold text-white tracking-tight">Privacy-Preserving DAO Portal</h2>
            <p className="text-slate-400 text-sm max-w-xl">
              Cast private, Sybil-resistant votes using Semaphore V4 Zero-Knowledge proofs and fund the treasury confidentially using Kohaku Privacy Pools.
            </p>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-6 w-full md:w-auto font-mono text-center md:text-left">
            <div className="bg-slate-950/50 border border-slate-800/40 p-4 rounded-2xl">
              <span className="text-slate-500 text-xs uppercase tracking-wider block mb-1">DAO Members</span>
              <span className="text-cyan-400 text-xl font-bold">{daoMembers.length}</span>
            </div>
            <div className="bg-slate-950/50 border border-slate-800/40 p-4 rounded-2xl">
              <span className="text-slate-500 text-xs uppercase tracking-wider block mb-1">Proposals</span>
              <span className="text-purple-400 text-xl font-bold">{proposalCount}</span>
            </div>
            <div className="col-span-2 md:col-span-1 bg-slate-950/50 border border-slate-800/40 p-4 rounded-2xl">
              <span className="text-slate-500 text-xs uppercase tracking-wider block mb-1">Treasury Balance</span>
              <span className="text-emerald-400 text-xl font-bold">{erc20Balance.slice(0, 6)} aeUSD</span>
            </div>
          </div>
        </section>

        {/* Tab Selector */}
        <div className="flex border-b border-slate-800">
          <button 
            onClick={() => setActiveTab('governance')}
            className={`flex items-center gap-2 px-6 py-3.5 text-sm font-semibold border-b-2 transition duration-300 ${activeTab === 'governance' ? 'border-cyan-500 text-cyan-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
          >
            <Vote className="h-4 w-4" />
            ZK Governance
          </button>
          <button 
            onClick={() => setActiveTab('shield')}
            className={`flex items-center gap-2 px-6 py-3.5 text-sm font-semibold border-b-2 transition duration-300 ${activeTab === 'shield' ? 'border-purple-500 text-purple-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
          >
            <Coins className="h-4 w-4" />
            Shield Treasury
          </button>
        </div>

        {/* Tab 1: Governance Tab */}
        {activeTab === 'governance' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            
            {/* Left Side: ZK Identity and Member Status */}
            <div className="flex flex-col gap-8 lg:col-span-1">
              
              {/* ZK Identity Card */}
              <div className="bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800/60 rounded-3xl p-6 shadow-xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-cyan-500/5 rounded-full blur-3xl"></div>
                <div className="flex items-center gap-3 mb-5">
                  <div className="p-2 bg-cyan-500/10 rounded-lg text-cyan-400">
                    <UserCheck className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-bold text-white">ZK Identity Manager</h3>
                </div>

                {!identity ? (
                  <div className="flex flex-col gap-4 text-center py-6">
                    <p className="text-slate-400 text-sm">
                      Generate a unique Semaphore zero-knowledge identity locally in your browser. This identity is used to vote anonymously.
                    </p>
                    <button 
                      onClick={generateZKIdentity}
                      className="w-full py-3 bg-gradient-to-r from-cyan-500 to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 text-white font-semibold rounded-xl shadow-lg shadow-cyan-500/15 hover:shadow-cyan-400/20 transform hover:-translate-y-0.5 active:translate-y-0 transition duration-300 text-sm"
                    >
                      Generate ZK Identity
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-5">
                    {/* Identity Details */}
                    <div className="bg-slate-950 border border-slate-900 rounded-2xl p-4 flex flex-col gap-3 font-mono text-xs">
                      <div>
                        <span className="text-slate-500 block mb-1">Identity Commitment (Public)</span>
                        <span className="text-cyan-400 break-all select-all font-bold">{identityCommitment}</span>
                      </div>
                      <div className="border-t border-slate-900 pt-3">
                        <span className="text-slate-500 block mb-1 flex items-center gap-1">
                          <EyeOff className="h-3 w-3 text-purple-400" />
                          Private Key Seed (Secret)
                        </span>
                        <span className="text-purple-400 break-all select-all">{identitySecret.slice(0, 16)}...{identitySecret.slice(-16)}</span>
                      </div>
                    </div>

                    {/* Member On-chain Status */}
                    <div className="flex items-center justify-between p-3.5 bg-slate-900/60 border border-slate-800/40 rounded-2xl">
                      <span className="text-slate-400 text-sm">On-chain Registration:</span>
                      {isJoined ? (
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/20">
                          <CheckCircle className="h-3 w-3" />
                          Registered
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-400 bg-amber-500/10 px-3 py-1 rounded-full border border-amber-500/20">
                          <AlertCircle className="h-3 w-3" />
                          Unregistered
                        </span>
                      )}
                    </div>

                    {!isJoined && (
                      <button 
                        onClick={joinDAO}
                        disabled={joining || !isConnected}
                        className="w-full py-3 bg-gradient-to-r from-purple-500 to-purple-600 hover:from-purple-400 hover:to-purple-500 disabled:opacity-50 text-white font-semibold rounded-xl shadow-lg shadow-purple-500/10 transition duration-300 text-sm flex items-center justify-center gap-2"
                      >
                        {joining ? (
                          <>
                            <RefreshCw className="h-4 w-4 animate-spin" />
                            Registering Identity...
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-4 w-4" />
                            Join DAO (Submit Commitment)
                          </>
                        )}
                      </button>
                    )}

                    <div className="flex justify-between items-center gap-2">
                      <button 
                        onClick={generateZKIdentity}
                        className="text-xs text-slate-500 hover:text-slate-300 underline font-semibold transition"
                      >
                        Regenerate Identity
                      </button>
                      <button 
                        onClick={() => {
                          localStorage.removeItem('aegis_identity_private_key');
                          setIdentity(null);
                          setIdentityCommitment("");
                          setIdentitySecret("");
                        }}
                        className="text-xs text-red-500/70 hover:text-red-400 underline font-semibold transition"
                      >
                        Clear Local Cache
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Create Proposal Card */}
              <div className="bg-slate-900/40 border border-slate-800/60 rounded-3xl p-6 backdrop-blur-xl">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-purple-500/10 rounded-lg text-purple-400">
                    <Plus className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-bold text-white">Create DAO Proposal</h3>
                </div>

                <form onSubmit={handleCreateProposal} className="flex flex-col gap-4">
                  <div>
                    <label className="text-xs text-slate-500 block mb-1">Proposal Question / Description</label>
                    <textarea 
                      value={newProposalDesc}
                      onChange={(e) => setNewProposalDesc(e.target.value)}
                      placeholder="Should the DAO treasury fund local developer workshops?"
                      rows={3}
                      className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 text-slate-200 p-3 rounded-xl text-sm focus:outline-none transition duration-300 resize-none placeholder-slate-600"
                    />
                  </div>
                  <button 
                    type="submit"
                    disabled={creatingProposal || !newProposalDesc || !isConnected}
                    className="w-full py-2.5 bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200 disabled:opacity-50 font-semibold rounded-xl transition duration-300 text-sm flex items-center justify-center gap-2"
                  >
                    {creatingProposal ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" />
                        Creating...
                      </>
                    ) : (
                      <>
                        <Plus className="h-4 w-4" />
                        Publish Proposal
                      </>
                    )}
                  </button>
                </form>
              </div>

            </div>

            {/* Right Side: Proposal Board (Main Section) */}
            <div className="flex flex-col gap-6 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Layers className="h-5 w-5 text-cyan-400" />
                  Active Governance Proposals
                </h3>
                <button 
                  onClick={loadDAOState}
                  disabled={loading}
                  className="p-2 text-slate-500 hover:text-slate-300 border border-slate-800 hover:border-slate-700 bg-slate-950/60 rounded-xl transition duration-300"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {proposals.length === 0 ? (
                <div className="bg-slate-900/20 border border-slate-800/40 rounded-3xl p-12 text-center text-slate-500">
                  <HelpCircle className="h-12 w-12 mx-auto mb-4 text-slate-700" />
                  <p className="text-sm font-semibold mb-1">No Proposals Found</p>
                  <p className="text-xs">Publish a proposal from the left side panel to start the voting.</p>
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  {proposals.map((prop) => (
                    <div 
                      key={prop.id} 
                      className="bg-slate-900/40 border border-slate-800/60 rounded-3xl p-6 backdrop-blur-xl hover:border-slate-800 transition duration-300 relative"
                    >
                      {/* Voting Progress Indicator Overlay */}
                      {votingProposalId === prop.id && (
                        <div className="absolute inset-0 bg-slate-950/90 rounded-3xl z-10 flex flex-col items-center justify-center p-6 text-center backdrop-blur-sm">
                          <RefreshCw className="h-8 w-8 text-cyan-400 animate-spin mb-3" />
                          <p className="text-sm font-semibold text-white mb-1">ZK Proof Voting</p>
                          <p className="text-xs text-cyan-400 font-mono">{votingStatus}</p>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-4 mb-4">
                        <div className="flex flex-col gap-1.5">
                          <span className="text-xs font-semibold text-cyan-400 font-mono tracking-wider uppercase">Proposal #{prop.id}</span>
                          <h4 className="text-base font-bold text-white leading-snug">{prop.description}</h4>
                        </div>
                        <span className={`text-xs px-3 py-1 rounded-full font-semibold border ${prop.isActive ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' : 'text-slate-500 bg-slate-900 border-slate-800'}`}>
                          {prop.isActive ? 'Active' : 'Closed'}
                        </span>
                      </div>

                      {/* Vote tally bar */}
                      <div className="bg-slate-950 border border-slate-900 rounded-2xl p-4 flex flex-col gap-3 mb-5">
                        <div className="flex justify-between items-center text-xs font-mono">
                          <span className="text-emerald-400 flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
                            Yes: {prop.yesVotes}
                          </span>
                          <span className="text-rose-500 flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block"></span>
                            No: {prop.noVotes}
                          </span>
                        </div>
                        {/* Graphical representation */}
                        <div className="h-2 w-full bg-slate-900 rounded-full overflow-hidden flex">
                          <div 
                            style={{ width: `${prop.yesVotes + prop.noVotes === 0 ? 50 : (prop.yesVotes / (prop.yesVotes + prop.noVotes)) * 100}%` }}
                            className="bg-emerald-500 h-full transition-all duration-500"
                          ></div>
                          <div 
                            style={{ width: `${prop.yesVotes + prop.noVotes === 0 ? 50 : (prop.noVotes / (prop.yesVotes + prop.noVotes)) * 100}%` }}
                            className="bg-rose-500 h-full transition-all duration-500"
                          ></div>
                        </div>
                      </div>

                      {/* Action buttons */}
                      {prop.isActive && (
                        <div className="flex items-center gap-3">
                          <button 
                            onClick={() => handleVote(prop.id, 1)}
                            disabled={!identity || !isJoined || votingProposalId !== null}
                            className="flex-1 py-3 text-xs font-bold bg-slate-950 border border-slate-800 hover:border-emerald-500/40 hover:text-emerald-400 hover:bg-emerald-500/5 rounded-2xl transition duration-300 flex items-center justify-center gap-2 disabled:opacity-40"
                          >
                            Vote Yes (Approve)
                          </button>
                          <button 
                            onClick={() => handleVote(prop.id, 0)}
                            disabled={!identity || !isJoined || votingProposalId !== null}
                            className="flex-1 py-3 text-xs font-bold bg-slate-950 border border-slate-800 hover:border-rose-500/40 hover:text-rose-400 hover:bg-rose-500/5 rounded-2xl transition duration-300 flex items-center justify-center gap-2 disabled:opacity-40"
                          >
                            Vote No (Reject)
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>
        )}

        {/* Tab 2: Shield Tab */}
        {activeTab === 'shield' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            
            {/* Left Column: Shield Form */}
            <div className="flex flex-col gap-8 lg:col-span-1">
              
              <div className="bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800/60 rounded-3xl p-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-purple-500/5 rounded-full blur-3xl"></div>
                <div className="flex items-center gap-3 mb-5">
                  <div className="p-2 bg-purple-500/10 rounded-lg text-purple-400">
                    <Coins className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-bold text-white">Shield Treasury Funds</h3>
                </div>

                <div className="flex flex-col gap-6">
                  {/* Faucet / Mint section */}
                  <div className="p-4 bg-slate-900/60 border border-slate-800/40 rounded-2xl flex items-center justify-between">
                    <div>
                      <span className="text-slate-500 text-xs block mb-0.5">Mock aeUSD Balance</span>
                      <span className="text-white text-base font-bold font-mono">{erc20Balance} aeUSD</span>
                    </div>
                    <button 
                      onClick={mintMockTokens}
                      disabled={minting || !isConnected}
                      className="px-3.5 py-2 text-xs font-semibold bg-slate-950 hover:bg-slate-900 border border-slate-800 rounded-xl transition duration-300 flex items-center gap-1.5"
                    >
                      {minting ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Zap className="h-3.5 w-3.5 text-yellow-400" />
                      )}
                      Mint aeUSD
                    </button>
                  </div>

                  {/* Shield input Form */}
                  <div className="flex flex-col gap-4">
                    <div>
                      <label className="text-xs text-slate-500 block mb-1">Amount to Shield (aeUSD)</label>
                      <input 
                        type="number"
                        value={shieldAmount}
                        onChange={(e) => setShieldAmount(e.target.value)}
                        placeholder="10"
                        className="w-full bg-slate-950 border border-slate-800 focus:border-purple-500 text-slate-200 p-3 rounded-xl text-sm font-mono focus:outline-none transition duration-300"
                      />
                    </div>

                    <button 
                      onClick={handleShield}
                      disabled={isShielding || !isConnected || parseFloat(shieldAmount) <= 0}
                      className="w-full py-3 bg-gradient-to-r from-purple-500 to-purple-600 hover:from-purple-400 hover:to-purple-500 disabled:opacity-50 text-white font-semibold rounded-xl shadow-lg shadow-purple-500/10 transition duration-300 text-sm flex items-center justify-center gap-2"
                    >
                      {isShielding ? (
                        <>
                          <RefreshCw className="h-4 w-4 animate-spin" />
                          Shielding...
                        </>
                      ) : (
                        <>
                          <Lock className="h-4 w-4" />
                          Shield Into Treasury
                        </>
                      )}
                    </button>

                    {isShielding && (
                      <p className="text-xs text-purple-400 font-mono text-center animate-pulse">
                        {shieldStatus}
                      </p>
                    )}
                  </div>

                  {/* Info callout */}
                  <div className="p-4 bg-purple-950/20 border border-purple-800/10 rounded-2xl flex gap-3">
                    <HelpCircle className="h-5 w-5 text-purple-400 shrink-0 mt-0.5" />
                    <p className="text-xs text-slate-400 leading-normal">
                      Shielding ERC20 tokens deposits them into the Mock Entrypoint contract, converting public tokens to a zero-knowledge precommitment commitment. The funds will reside in the DAO treasury shielded from public tracking.
                    </p>
                  </div>
                </div>
              </div>

            </div>

            {/* Right Column: Shielded History */}
            <div className="flex flex-col gap-6 lg:col-span-2">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Layers className="h-5 w-5 text-purple-400" />
                Confidential Shielding History (Local Logs)
              </h3>

              {shieldLogs.length === 0 ? (
                <div className="bg-slate-900/20 border border-slate-800/40 rounded-3xl p-12 text-center text-slate-500">
                  <Shield className="h-12 w-12 mx-auto mb-4 text-slate-700" />
                  <p className="text-sm font-semibold mb-1">No Shielded Deposits Found</p>
                  <p className="text-xs">Submit a shielded transaction from the left panel to list commitments.</p>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {shieldLogs.map((log, idx) => (
                    <div 
                      key={idx} 
                      className="bg-slate-900/40 border border-slate-800/60 rounded-2xl p-5 flex flex-col md:flex-row gap-4 justify-between items-start md:items-center backdrop-blur-xl hover:border-slate-800 transition"
                    >
                      <div className="flex items-center gap-4">
                        <div className="p-3 bg-emerald-500/10 rounded-xl text-emerald-400 border border-emerald-500/15">
                          <CheckCircle className="h-5 w-5" />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-sm font-bold text-white">Shielded {log.amount} aeUSD</span>
                          <span className="text-xs font-mono text-slate-500 break-all">Commitment: {log.precommitment}</span>
                        </div>
                      </div>
                      <div className="flex flex-col text-right font-mono text-xs text-slate-500 w-full md:w-auto">
                        <span>Time: {log.timestamp}</span>
                        <span className="text-purple-400 text-xs truncate max-w-xs md:max-w-none">Tx: {log.txHash.slice(0, 16)}...</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>
        )}

      </main>

      {/* Footer */}
      <footer className="w-full bg-slate-950 border-t border-slate-900 px-6 py-6 text-center text-slate-600 text-xs font-mono">
        &copy; 2026 Aegis-DAO. Developed for IITG.eth Hackathon (Road to Devcon). Powered by Semaphore & Kohaku.
      </footer>
    </div>
  );
}
