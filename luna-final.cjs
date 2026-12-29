// Step 2: Add ATA creation + mint supply to existing mint (or recreate everything)
const fs=require('fs'),os=require('os');
const{Connection,Keypair,LAMPORTS_PER_SOL,Transaction,SystemProgram}=require('@solana/web3.js');
const{TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync,createInitializeMintInstruction,createAssociatedTokenAccountIdempotentInstruction,createMintToInstruction}=require('@solana/spl-token');

(async()=>{
  console.log('=== LUNA STEP 2: ATA + SUPPLY ===');
  
  const wf=JSON.parse(fs.readFileSync(os.homedir()+'/Fabryka/makefun/wallet.json','utf8'));
  let sec;
  if(Array.isArray(wf))sec=Buffer.from(wf);else{
    const b=wf.agent_secretKeyB64||wf.secretKey;
    sec=Buffer.from(b,'base64').slice(0,64);
  }
  const kp=Keypair.fromSecretKey(new Uint8Array(sec));
  
  // Use publicnode RPC (worked for step 1!)
  const conn=new Connection('https://solana.publicnode.com','confirmed');
  
  const bal=await conn.getBalance(kp.publicKey);
  console.log(`balance ${(bal/LAMPORTS_PER_SOL).toFixed(6)} SOL`);
  
  // Need a NEW keypair this time since we're recreating from scratch anyway
  const MINT=Keypair.generate();
  const ATA=getAssociatedTokenAddressSync(MINT.publicKey,kp.publicKey);
  
  console.log('\\nmint:',MINT.publicKey.toBase58());
  console.log('ATA:',ATA.toBase58());
  
  // All in ONE tx now that we know basic init works on publicnode
  console.log('\n--- FULL TX: create + init + ata + supply ---');
  const bh=(await conn.getLatestBlockhash()).blockhash;
  const tx=new Transaction({feePayer:kp.publicKey,recentBlockhash:bh});
  
  const mintRent=await conn.getMinimumBalanceForRentExemption(82);
  const ataRent=await conn.getMinimumBalanceForRentExemption(165);
  
  console.log(`mint rent: ${mintRent/1e9} SOL`);
  console.log(`ata rent: ${ataRent/1e9} SOL`);
  console.log(`total cost estimate: ~${((mintRent+ataRent)/1e9).toFixed(6)} SOL + fees`);
  
  tx.add(SystemProgram.createAccount({fromPubkey:kp.publicKey,newAccountPubkey:MINT.publicKey,lamports:mintRent,space:82,programId:TOKEN_PROGRAM_ID}));
  tx.add(createInitializeMintInstruction(MINT.publicKey,6,kp.publicKey,null));
  tx.add(createAssociatedTokenAccountIdempotentInstruction(kp.publicKey,ATA,kp.publicKey,MINT.publicKey));
  tx.add(createMintToInstruction(MINT.publicKey,ATA,kp.publicKey,1_000_000_000*1e6,[kp.publicKey]));
  
  tx.sign(kp,MINT);
  
  try{
    const buf=Buffer.from(tx.serialize());
    console.log(`tx size: ${buf.length}`);
    
    const sig=await conn.sendRawTransaction(buf,{maxRetries:3});
    console.log('SIG:',sig.slice(0,20)+'...');
    
    for(let i=0;i<40;i++){
      await new Promise(r=>setTimeout(r,1000));
      const st=await conn.getSignatureStatuses([sig]);
      const s=st.value[0];
      if(s&&(s.confirmationStatus==='finalized')){console.log('\n✅ FINALIZED!');break;}
      process.stdout.write('.');
    }
    
    // Verify
    const accInfo=await conn.getAccountInfo(MINT.publicKey);
    if(accInfo){
      console.log('\n🪙 MINT EXISTS! Owner:',accInfo.owner.toString().slice(0,16)+'...');
      
      const ataBal=await conn.getTokenAccountBalance(ATA).catch(()=>null);
      if(ataBal)console.log('\n💰 BALANCE:',ataBal.value.uiAmountString,'LUNA');
    }
    
    console.log('\nExplorer: https://explorer.solana.com/address/'+MINT.publicKey.toBase58());
    
  }catch(e){console.log('\n❌ FAIL:',String(e).slice(0,400));}
})();