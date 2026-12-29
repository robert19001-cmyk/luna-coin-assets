// Final attempt: split into two transactions, check balance after each step
const fs=require('fs');const os=require('os');const path=require('path');
const{Connection,Keypair,SystemProgram,LAMPORTS_PER_SOL}=require('@solana/web3.js');
const{TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync,createInitializeMintInstruction,createAssociatedTokenAccountIdempotentInstruction,createMintToInstruction}=require('@solana/spl-token');
const{createCreateMetadataAccountV3Instruction,PROGRAM_ID:META_PROG}=require('@metaplex-foundation/mpl-token-metadata');

(async()=>{
  console.log('=== LUNA COIN MINT - TWO-STEP APPROACH ===');
  
  const cfg=JSON.parse(fs.readFileSync(os.homedir()+'/Fabryka/makefun/wallet.json','utf8'));
  let sec;
  if(Array.isArray(cfg))sec=Buffer.from(cfg);else{
    const b=cfg.agent_secretKeyB64||cfg.secretKey;
    sec=Buffer.from(b,'base64').slice(0,64);
  }
  const kp=Keypair.fromSecretKey(new Uint8Array(sec));
  
  // Use publicnode which gives lower rent estimates
  const conn=new Connection('https://solana.publicnode.com','confirmed');
  
  console.log(`signer: ${kp.publicKey.toBase58()}`);
  const bal=await conn.getBalance(kp.publicKey);
  console.log(`balance: ${(bal/LAMPORTS_PER_SOL).toFixed(6)} SOL\n`);
  
  if(bal < 20_000_000){console.log('NEED MORE SOL (>0.02) — top up manually');process.exit(1);}
  
  // Create mint account
  const MINT=Keypair.generate();
  const ATA=getAssociatedTokenAddressSync(MINT.publicKey,kp.publicKey);
  const [META]=PublicKey.findProgramAddressSync(
    [Buffer.from('metadata'),Buffer.from(META_PROG.toBuffer()),MINT.publicKey.toBuffer()], META_PROG);
  
  console.log('mint:',MINT.publicKey.toBase58());
  console.log('ATA:',ATA.toBase58());
  console.log('metadata PDA:',META.toBase58());
  
  // STEP 1: Create mint + initialize in one tx
  console.log('\n--- STEP 1: create + init ---');
  const bh1=(await conn.getLatestBlockhash()).blockhash;
  const tx1=new Transaction({feePayer:kp.publicKey,recentBlockhash:bh1});
  
  const mintRent=await conn.getMinimumBalanceForRentExemption(82);
  tx1.add(SystemProgram.createAccount({fromPubkey:kp.publicKey,newAccountPubkey:MINT.publicKey,lamports:mintRent,space:82,programId:TOKEN_PROGRAM_ID}));
  tx1.add(createInitializeMintInstruction(MINT.publicKey,6,kp.publicKey,null));
  
  tx1.sign(kp,MINT);
  
  try{
    const sig1=await conn.sendRawTransaction(Buffer.from(tx1.serialize()),{maxRetries:3});
    console.log('SIG:',sig1.slice(0,20)+'...');
    for(let i=0;i<20;i++){
      await new Promise(r=>setTimeout(r,1000));
      const st=await conn.getSignatureStatuses([sig1]);
      if(st.value[0]?.confirmationStatus==='finalized'){console.log('STATUS: finalized');break;}
      process.stdout.write('.');
    }
    console.log('✅ Step 1 done');
    
    const newBal=await conn.getBalance(kp.publicKey);
    console.log(`balance now: ${(newBal/LAMPORTS_PER_SOL).toFixed(6)} SOL`);
    
  }catch(e){console.log('❌ STEP 1 FAILED:',String(e).slice(0,300));process.exit(1);}
  
  // STEP 2: Create ATA + mint supply + metadata in another tx
  console.log('\n--- STEP 2: ata + mint supply + metadata ---');
  const bh2=(await conn.getLatestBlockhash()).blockhash;
  const tx2=new Transaction({feePayer:kp.publicKey,recentBlockhash:bh2});
  
  tx2.add(createAssociatedTokenAccountIdempotentInstruction(kp.publicKey,ATA,kp.publicKey,MINT.publicKey));
  tx2.add(createMintToInstruction(MINT.publicKey,ATA,kp.publicKey,1_000_000_000*1e6,[kp.publicKey]));
  tx2.add(createCreateMetadataAccountV3Instruction(
    {metadata:META,mint:MINT.publicKey,mintAuthority:kp.publicKey,payer:kp.publicKey,updateAuthority:kp.publicKey},
    {createMetadataAccountArgsV3:{data:{name:'Luna Coin',symbol:'LUNA',uri:'https://raw.githubusercontent.com/robert19001-cmyk/luna-coin-assets/main/token.json',sellerFeeBasisPoints:0,creators:null,collection:null,uses:null},isMutable:true,collectionDetails:null}}
  ));
  
  tx2.sign(kp,MINT);
  
  try{
    const buf2=Buffer.from(tx2.serialize());
    console.log(`tx size: ${buf2.length}`);
    
    const sig2=await conn.sendRawTransaction(buf2,{maxRetries:3});
    console.log('SIG:',sig2.slice(0,20)+'...');
    
    for(let i=0;i<30;i++){
      await new Promise(r=>setTimeout(r,1500));
      const st=await conn.getSignatureStatuses([sig2]);
      const s=st.value[0];
      if(s&&(s.confirmationStatus==='confirmed'||s.confirmationStatus==='finalized')){
        console.log('STATUS:',s.confirmationStatus);
        if(s.err)console.log('ERROR details:',JSON.stringify(s.err).slice(0,200));
        break;
      }
      process.stdout.write('.');
    }
    
    // Verify everything exists
    const accInfo=await conn.getAccountInfo(MINT.publicKey);
    if(accInfo){
      console.log('\n🪙 MINT CONFIRMED! Owner:',accInfo.owner.toString().slice(0,16)+'...');
      
      const ataBal=await conn.getTokenAccountBalance(ATA).catch(()=>null);
      if(ataBal){
        console.log('\n💰 BALANCE:',ataBal.value.uiAmountString,'LUNA');
      }
      
      // Check metadata URL accessibility
      try{
        const res=await fetch('https://raw.githubusercontent.com/robert19001-cmyk/luna-coin-assets/main/token.json',{method:'HEAD'});
        console.log('\nmulti-uri status:',res.status,'(should be 200 or 304)');
      }catch{}
      
      console.log('\nExplorer: https://explorer.solana.com/address/'+MINT.publicKey.toBase58());
    }
  }catch(e){console.log('\n❌ STEP 2 FAILED:',String(e).slice(0,400));}
})();