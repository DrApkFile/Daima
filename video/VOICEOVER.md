In Lagos the light goes without warning. Nigeria's grid collapsed twelve times in 2024. When it goes, my laptop dies, and so does the job it was running. And it's not just Lagos. Businesses in Pakistan and Bangladesh lose power more than twenty times a month, while more people than ever train their own models.

So now I start my long jobs with Daima. Same command, one word in front.

While the light is on, the job runs on my laptop like normal. Every few seconds Daima sends a heartbeat to my own Fly.io Sprite and copies my latest checkpoint there.

Now watch. I pull the plug. The heartbeats stop. The Sprite waits a moment, in case it's just the network, then takes the job from the last checkpoint and keeps going.

It finishes, and it checks its answer against a run that was never interrupted. Same answer, to the last bit.

Then the results land in my Box folder, through the Sprites Box connector, so I can open them on my phone while the laptop is still dead. The Sprite never holds my Box password. Then it goes back to sleep, so I only pay while it's working.

If my laptop wakes up late and tries to carry on, it gets fenced out and stops its own copy. There's never two of the same job running. I tested that against two thousand random orders of events.

I ran five real power cuts from a remote machine to the Sprite. Five out of five finished with the same answer, and the Sprite took over within two seconds of the grace period. Without Daima, none of those five would finish until the light came back, and most jobs would start again from zero.

Daima. When the light goes, the job keeps going. Try it yourself: the link is right here.
